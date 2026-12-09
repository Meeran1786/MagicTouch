// Sends email from the owner console (invoices, receipts, reminders) through the company's own
// mailbox over SMTP: Google Workspace, Zoho, Microsoft 365 or any provider. No outside library:
// plain SMTP with STARTTLS (port 587) or TLS from the start (port 465), AUTH PLAIN/LOGIN, and a
// MIME message with an HTML part, a text part and attachments.
//
//   const r = await sendMail(smtp, { from, to: ["a@x.in"], cc, replyTo, subject, text, html,
//     attachments: [{ filename, contentType, content: Buffer }] })   → { ok, id } or throws
// smtp: { host, port, secure (465), user, pass, rejectUnauthorized (default true) }
import net from "node:net";
import tls from "node:tls";
import crypto from "node:crypto";
import os from "node:os";

const EMAIL_RE = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;"]+$/;
export const isEmail = (s) => EMAIL_RE.test(String(s || "").trim());
/** "a@x.in, b@y.in; c@z.in" → ["a@x.in", "b@y.in", "c@z.in"], only well-formed ones */
export const emailList = (s) =>
  String(s || "")
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(isEmail);

// RFC 2047 for a header with non-ASCII (₹, names)
const word = (s) => (/^[\x20-\x7E]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const b64lines = (buf) => buf.toString("base64").replace(/.{1,76}/g, "$&\r\n");
const fromHeader = (name, addr) => (name ? `${word(name.replace(/"/g, ""))} <${addr}>` : addr);

/** The whole message (headers + body) as a string with CRLF line ends. */
export function buildMessage({
  from,
  fromName,
  to,
  cc = [],
  replyTo,
  subject,
  text,
  html,
  attachments = [],
  now = new Date(),
}) {
  const domain = from.split("@")[1] || "localhost";
  const id = `<${crypto.randomBytes(12).toString("hex")}@${domain}>`;
  const mixed = "mt-mixed-" + crypto.randomBytes(8).toString("hex");
  const alt = "mt-alt-" + crypto.randomBytes(8).toString("hex");
  const h = [
    `From: ${fromHeader(fromName, from)}`,
    `To: ${to.join(", ")}`,
    ...(cc.length ? [`Cc: ${cc.join(", ")}`] : []),
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${word(subject)}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${id}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${mixed}"`,
  ];
  const body = [
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(Buffer.from(text || "", "utf8")),
    `--${alt}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(Buffer.from(html || "", "utf8")),
    `--${alt}--`,
    ...attachments.flatMap((a) => [
      `--${mixed}`,
      `Content-Type: ${a.contentType || "application/octet-stream"}; name="${a.filename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; filename="${a.filename}"`,
      "",
      b64lines(a.content),
    ]),
    `--${mixed}--`,
    "",
  ];
  return { id, data: h.join("\r\n") + "\r\n\r\n" + body.join("\r\n") };
}

/** One SMTP conversation. Reads replies line by line (multi-line replies end at "NNN "). */
function session(sock) {
  let buf = "";
  let waiting = null;
  const replies = [];
  const pump = () => {
    for (;;) {
      // a reply may have many lines ("250-…"); it is complete at its "NNN " line
      let rest = buf;
      const lines = [];
      let code = 0;
      for (;;) {
        const m = /^(\d{3})([ -])([^\r\n]*)\r?\n/.exec(rest);
        if (!m) return;
        lines.push(m[3]);
        rest = rest.slice(m[0].length);
        if (m[2] === " ") {
          code = Number(m[1]);
          break;
        }
      }
      buf = rest;
      replies.push({ code, text: lines.join("\n") });
      if (waiting) {
        const w = waiting;
        waiting = null;
        w.resolve(replies.shift());
      }
    }
  };
  const attach = (s) => {
    s.setEncoding("utf8");
    s.on("data", (d) => {
      buf += d;
      pump();
    });
    s.on("error", (e) => waiting && waiting.reject(e));
    s.on("close", () => waiting && waiting.reject(new Error("The mail server closed the connection.")));
  };
  attach(sock);
  return {
    read: () =>
      replies.length
        ? Promise.resolve(replies.shift())
        : new Promise((resolve, reject) => {
            waiting = { resolve, reject };
          }),
    attach,
  };
}

export async function sendMail(smtp, msg, { timeoutMs = 20000 } = {}) {
  if (!smtp || !smtp.host || !smtp.user || !smtp.pass) throw new Error("Email is not set up yet (Settings → Email).");
  const to = msg.to.filter(isEmail);
  const cc = (msg.cc || []).filter(isEmail);
  if (!to.length) throw new Error("No email address to send to.");
  const port = Number(smtp.port) || 587;
  const secure = smtp.secure ?? port === 465;
  const tlsOpts = { servername: smtp.host, rejectUnauthorized: smtp.rejectUnauthorized !== false };
  let sock = await new Promise((resolve, reject) => {
    const s = secure
      ? tls.connect({ host: smtp.host, port, ...tlsOpts }, () => resolve(s))
      : net.connect({ host: smtp.host, port }, () => resolve(s));
    s.once("error", reject);
  });
  sock.setTimeout(timeoutMs, () => sock.destroy(new Error("The mail server did not answer in time.")));
  let io = session(sock);
  const expect = async (codes, what) => {
    const r = await io.read();
    if (!codes.includes(r.code)) throw new Error(`The mail server refused ${what}: ${r.code} ${r.text.split("\n")[0]}`);
    return r;
  };
  const cmd = async (line, codes, what) => {
    sock.write(line + "\r\n");
    return expect(codes, what);
  };
  try {
    await expect([220], "the connection");
    const me = os.hostname().replace(/[^A-Za-z0-9.-]/g, "") || "magictouch";
    let ehlo = await cmd(`EHLO ${me}`, [250], "EHLO");
    // starttls: false only for a mail relay on the same machine (and the tests)
    if (!secure && smtp.starttls !== false) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new Error("The mail server does not offer STARTTLS; use port 465.");
      await cmd("STARTTLS", [220], "STARTTLS");
      sock.removeAllListeners("data");
      sock = await new Promise((resolve, reject) => {
        const s = tls.connect({ socket: sock, ...tlsOpts }, () => resolve(s));
        s.once("error", reject);
      });
      sock.setTimeout(timeoutMs, () => sock.destroy(new Error("The mail server did not answer in time.")));
      io = session(sock);
      ehlo = await cmd(`EHLO ${me}`, [250], "EHLO");
    }
    if (/AUTH[ =][^\n]*PLAIN/i.test(ehlo.text)) {
      const tok = Buffer.from(`\0${smtp.user}\0${smtp.pass}`, "utf8").toString("base64");
      await cmd(`AUTH PLAIN ${tok}`, [235], "the sign-in (check the user and app password)");
    } else {
      await cmd("AUTH LOGIN", [334], "AUTH LOGIN");
      await cmd(Buffer.from(smtp.user).toString("base64"), [334], "the user name");
      await cmd(Buffer.from(smtp.pass).toString("base64"), [235], "the sign-in (check the user and app password)");
    }
    const from = msg.from || smtp.user;
    await cmd(`MAIL FROM:<${from}>`, [250], "the sender");
    for (const r of [...to, ...cc]) await cmd(`RCPT TO:<${r}>`, [250, 251], `the address ${r}`);
    await cmd("DATA", [354], "DATA");
    const { id, data } = buildMessage({ ...msg, from, to, cc });
    // dot-stuffing: a line that starts with "." gets one more
    sock.write(data.replace(/\r\n\./g, "\r\n..") + "\r\n.\r\n");
    await expect([250], "the message");
    await cmd("QUIT", [221, 250], "QUIT").catch(() => {});
    return { ok: true, id };
  } finally {
    sock.destroy();
  }
}

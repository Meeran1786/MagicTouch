// Worksheets and exit tickets in Hindi, Telugu and Urdu: the sheet's own words (headings, instructions,
// Name / Roll no / Date, the answer key) are printed in English with the school's chosen language beside
// them, so a child and their family can follow the sheet in the language they speak at home. The
// questions stay as written in the bank (English medium). Rows are [English, Hindi, Telugu, Urdu].
// Our own translations, flagged for native-speaker review.
export const WS_LANGS = {
  "en-IN": "English only",
  "hi-IN": "हिंदी",
  "te-IN": "తెలుగు",
  "ur-IN": "اردو",
};
const rows = [
  ["Worksheet", "कार्यपत्रक", "వర్క్‌షీట్", "ورک شیٹ"],
  ["Exit ticket", "निकास पर्ची", "నిష్క్రమణ చీటీ", "روانگی پرچی"],
  ["Answer key", "उत्तर कुंजी", "జవాబుల కీ", "جوابات کی کلید"],
  ["Name:", "नाम:", "పేరు:", "نام:"],
  ["Roll no:", "रोल नंबर:", "రోల్ నంబర్:", "رول نمبر:"],
  ["Date:", "तारीख:", "తేదీ:", "تاریخ:"],
  ["Answer:", "उत्तर:", "జవాబు:", "جواب:"],
  ["Today I can:", "आज मैं कर सकता/सकती हूँ:", "ఈ రోజు నేను చేయగలను:", "آج میں کر سکتا/سکتی ہوں:"],
  ["Word", "शब्द", "పదం", "لفظ"],
  ["Letter", "अक्षर", "అక్షరం", "حرف"],
  ["Meaning", "अर्थ", "అర్థం", "معنی"],
  ["Key words", "मुख्य शब्द", "ముఖ్య పదాలు", "اہم الفاظ"],
  [
    "Write the letter of the right meaning next to each word.",
    "हर शब्द के आगे सही अर्थ का अक्षर लिखिए।",
    "ప్రతి పదం పక్కన సరైన అర్థం యొక్క అక్షరం రాయండి.",
    "ہر لفظ کے آگے صحیح معنی کا حرف لکھیے۔",
  ],
  ["Choose the correct answer", "सही उत्तर चुनिए", "సరైన జవాబును ఎంచుకోండి", "صحیح جواب چنیے"],
  ["Tick the right option.", "सही विकल्प पर सही का निशान लगाइए।", "సరైన ఎంపికకు టిక్ పెట్టండి.", "صحیح انتخاب پر نشان لگائیے۔"],
  ["Fill in the blanks", "रिक्त स्थान भरिए", "ఖాళీలను పూరించండి", "خالی جگہ پُر کیجیے"],
  ["Write the missing word.", "छूटा हुआ शब्द लिखिए।", "లేని పదాన్ని రాయండి.", "چھوٹا ہوا لفظ لکھیے۔"],
  ["Answer in a few sentences", "कुछ वाक्यों में उत्तर दीजिए", "కొన్ని వాక్యాలలో జవాబు రాయండి", "چند جملوں میں جواب دیجیے"],
  ["Write your answer on the lines.", "अपना उत्तर रेखाओं पर लिखिए।", "మీ జవాబును గీతలపై రాయండి.", "اپنا جواب لکیروں پر لکھیے۔"],
  ["One thing I learnt today:", "आज मैंने एक बात सीखी:", "ఈ రోజు నేను నేర్చుకున్న ఒక విషయం:", "آج میں نے ایک بات سیکھی:"],
  [
    "One question I still have:",
    "एक प्रश्न जो अब भी मेरे मन में है:",
    "ఇంకా నాకున్న ఒక ప్రశ్న:",
    "ایک سوال جو اب بھی میرے ذہن میں ہے:",
  ],
  ["Science", "विज्ञान", "విజ్ఞాన శాస్త్రం", "سائنس"],
  ["Mathematics", "गणित", "గణితం", "ریاضی"],
  ["Social Science", "सामाजिक विज्ञान", "సాంఘిక శాస్త్రం", "سماجی علوم"],
  ["Social Studies", "सामाजिक अध्ययन", "సాంఘిక అధ్యయనాలు", "معاشرتی علوم"],
  ["Physics", "भौतिकी", "భౌతిక శాస్త్రం", "طبیعیات"],
  ["Chemistry", "रसायन विज्ञान", "రసాయన శాస్త్రం", "کیمیا"],
  ["Biology", "जीव विज्ञान", "జీవ శాస్త్రం", "حیاتیات"],
  ["Economics", "अर्थशास्त्र", "అర్థశాస్త్రం", "معاشیات"],
  ["Physical Science", "भौतिक विज्ञान", "భౌతిక రసాయన శాస్త్రం", "طبیعی سائنس"],
  ["Biological Science", "जीव विज्ञान", "జీవ శాస్త్రం", "حیاتیاتی سائنس"],
];
export const WS_TEXT = { "hi-IN": {}, "te-IN": {}, "ur-IN": {} };
for (const [en, hi, te, ur] of rows) {
  WS_TEXT["hi-IN"][en] = hi;
  WS_TEXT["te-IN"][en] = te;
  WS_TEXT["ur-IN"][en] = ur;
}

/** The line in the chosen language, or null (English, or no translation). */
export const wsText = (en, lang) => (WS_TEXT[lang] && WS_TEXT[lang][en]) || null;

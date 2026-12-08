// The school's front door: its name and logo, and one tile for each kind of user.
import { loadBranding } from "/shared/branding.js";
import "/shared/app-bar.js";

const $ = (id) => document.getElementById(id);

loadBranding().then((b) => {
  if (b.name) {
    $("hmSchool").textContent = b.name;
    document.title = b.name + " · MagicTouch";
  } else {
    $("hmKicker").textContent = "Welcome to";
    $("hmSchool").textContent = "MagicTouch for schools";
  }
  if (b.logo) {
    $("hmLogo").src = b.logo;
    $("hmLogo").alt = (b.name || "School") + " logo";
    $("hmLogoBox").hidden = false;
  }
});

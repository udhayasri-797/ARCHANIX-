"use strict";
// Administrator login / first-time setup page.
const $ = id => document.getElementById(id);
const API = location.port === "3000" ? "/api" : "http://127.0.0.1:3000/api";
const TOKEN = "enerwise.token";
let needsSetup = false;

async function call(path, method = "GET", body) {
  const res = await fetch(API + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  let out = {};
  try { out = await res.json(); }
  catch (e) { if (!res.ok) throw Object.assign(new Error("Request failed (" + res.status + ")"), { code: res.status }); throw e; }
  if (!res.ok) throw Object.assign(new Error(out.error || "Request failed"), { code: res.status });
  return out;
}
const error = msg => $("loginError").textContent = msg;
const setStatus = msg => $("loginStatus").textContent = msg;
// Grid-charge gauge fills as the administrator enters credentials.
const bars = typeof document.querySelectorAll === "function" ? [...document.querySelectorAll("#charge i")] : [];
const charge = () => {
  const level = Math.min(bars.length, Math.ceil($("password").value.length / 2));
  bars.forEach((bar, i) => bar.classList.toggle("lit", i < level));
  if ($("charge")) $("charge").dataset.level = level;
};
$("password").oninput = charge;
// Outline eye toggle for showing / hiding the password.
function bindEye(buttonId, inputId) {
  const btn = $(buttonId), input = $(inputId);
  if (!btn || !input) return;
  btn.onclick = () => {
    const show = input.type !== "text";
    input.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
  };
}
bindEye("togglePassword", "password");

async function init() {
  try {
    const setup = await call("/auth/setup");
    needsSetup = !!setup.needsSetup;
    $("loginTitle").textContent = needsSetup ? "Create Admin Login" : "Admin Login";
    $("loginHint").textContent = needsSetup
      ? "No administrator exists yet. Choose an email and a password of at least 8 characters."
      : "Log in to sync readings and room checks with the SQLite database.";
    $("loginSubmit").textContent = needsSetup ? "Create & Login" : "Login";
    $("password").placeholder = needsSetup ? "At least 8 characters" : "Password";

    const token = sessionStorage.getItem(TOKEN);
    if (token) {
      const res = await fetch(API + "/buildings", { headers: { Authorization: "Bearer " + token } });
      if (res.ok) return location.assign("index.html");
      sessionStorage.removeItem(TOKEN);
    }
  } catch (e) {
    setStatus("Backend not reached. Start it with npm start, then reload this page.");
    $("loginSubmit").disabled = true;
  }
}

$("adminLogin").onsubmit = async e => {
  e.preventDefault();
  error("");
  const email = $("email").value.trim(), password = $("password").value;
  if (!email || !password) return error("Enter both email and password.");
  if (needsSetup) {
    if (password.length < 8) return error("Use at least 8 characters.");
  }
  $("loginSubmit").disabled = true;
  try {
    const { token } = await call("/auth/login", "POST", { email, password });
    sessionStorage.setItem(TOKEN, token);
    location.assign("index.html");
  } catch (err) {
    error(err.code === 401 ? "Wrong email or password." : err.message);
    $("loginSubmit").disabled = false;
  }
};

init();

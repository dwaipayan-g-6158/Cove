const site = new URLSearchParams(window.location.search).get("site");
if (site) document.getElementById("site").textContent = site;

chrome.storage.local.get("focus").then(({ focus }) => {
  if (focus?.reason) document.getElementById("reason").textContent = focus.reason;
});

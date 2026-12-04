"use strict";

(() => {
  const notice = document.getElementById("install-notice");
  const installButton = document.getElementById("install-app");
  const dialog = document.getElementById("install-dialog");
  const confirmButton = document.getElementById("confirm-install");
  const instructions = document.getElementById("install-instructions");
  const closeButton = document.getElementById("close-install");
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  let installPrompt = null;

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {});
    });
  }

  if (standalone) return;

  const openInstallDialog = () => {
    if (installPrompt) {
      instructions.textContent = "Toca el botón para agregar la bitácora a tu dispositivo.";
      confirmButton.hidden = false;
    } else if (isIOS) {
      instructions.textContent =
        "En Safari, toca Compartir y después selecciona “Agregar a pantalla de inicio”.";
      confirmButton.hidden = true;
    }

    if (!dialog.open) dialog.showModal();
  };

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    notice.hidden = false;

    if (!sessionStorage.getItem("visionfund.install-notice-seen")) {
      sessionStorage.setItem("visionfund.install-notice-seen", "1");
      window.setTimeout(openInstallDialog, 700);
    }
  });

  if (isIOS) notice.hidden = false;

  installButton.addEventListener("click", openInstallDialog);
  closeButton.addEventListener("click", () => dialog.close());

  confirmButton.addEventListener("click", async () => {
    if (!installPrompt) return;

    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    dialog.close();
  });

  window.addEventListener("appinstalled", () => {
    notice.hidden = true;
    dialog.close();
    installPrompt = null;
  });
})();

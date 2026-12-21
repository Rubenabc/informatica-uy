(function () {
  function positionMenu(menu) {
    if (!menu.matches(":popover-open")) return;
    var trigger = document.querySelector('[popovertarget="' + menu.id + '"]');
    if (!trigger) return;

    var triggerRect = trigger.getBoundingClientRect();
    var menuRect = menu.getBoundingClientRect();
    var left = Math.max(8, Math.min(triggerRect.left, window.innerWidth - menuRect.width - 8));
    var top = triggerRect.bottom;

    if (top + menuRect.height > window.innerHeight - 8 && triggerRect.top - menuRect.height >= 8) {
      top = triggerRect.top - menuRect.height;
    }

    menu.style.left = left + "px";
    menu.style.top = top + "px";
  }

  var menus = Array.prototype.slice.call(document.querySelectorAll("nav .nav-menu[popover]"));
  menus.forEach(function (menu) {
    var trigger = document.querySelector('[popovertarget="' + menu.id + '"]');
    if (!trigger) return;

    menu.addEventListener("toggle", function (event) {
      trigger.setAttribute("aria-expanded", String(event.newState === "open"));
      if (event.newState === "open") requestAnimationFrame(function () { positionMenu(menu); });
    });

    if (typeof menu.showPopover !== "function") {
      function closeMenu() {
        menu.classList.remove("menu-abierto");
        trigger.setAttribute("aria-expanded", "false");
      }

      trigger.addEventListener("click", function (event) {
        event.preventDefault();
        var open = menu.classList.toggle("menu-abierto");
        trigger.setAttribute("aria-expanded", String(open));
      });
      document.addEventListener("click", function (event) {
        if (!menu.contains(event.target) && !trigger.contains(event.target)) closeMenu();
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && menu.classList.contains("menu-abierto")) {
          closeMenu();
          trigger.focus();
        }
      });
    }
  });

  function repositionOpenMenus() {
    menus.forEach(positionMenu);
  }
  window.addEventListener("resize", repositionOpenMenus);
  window.addEventListener("scroll", repositionOpenMenus, true);

  document.querySelectorAll("[data-share]").forEach(function (button) {
    button.addEventListener("click", async function () {
      var status = document.getElementById("share-status");
      try {
        if (navigator.share) {
          await navigator.share({ title: document.title, url: window.location.href });
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(window.location.href);
          if (status) status.textContent = "Enlace copiado.";
        } else {
          throw new Error("No hay una función de compartir disponible en este navegador.");
        }
      } catch (error) {
        if (error.name !== "AbortError") {
          if (status) status.textContent = "No se pudo compartir el enlace.";
          console.error("No se pudo compartir el enlace.", error);
        }
      }
    });
  });
})();

/* NAVIDAD 2026 — música navideña (borrar esta línea en enero) */
(function(){var s=document.createElement("script");s.src="/navidad-musica.js";s.defer=true;document.head.appendChild(s);})();

const address = location.hash.slice(1);
const byId = (id) => document.getElementById(id);

const isValid = /^127\.0\.0\.1:\d{1,5}\/[0-9a-f-]{36}$/.test(address);

function finish(title, text) {
  byId("title").textContent = title;
  byId("text").textContent = text;
  byId("actions").remove();
}

async function answer(isAllowed) {
  byId("allow").disabled = byId("refuse").disabled = true;
  const isConnected = await (globalThis.browser ?? chrome).runtime.sendMessage({ address, isAllowed });
  if (!isAllowed) return finish("Reddedildi", "Tekmil bu profile bağlanmadı. Bu sekmeyi kapatabilirsin.");
  if (!isConnected) return finish("Bağlanılamadı", "İsteğin süresi dolmuş. İşi yeniden başlat.");
  window.close();
}

if (isValid) {
  fetch(`http://${address}/opened`, { mode: "no-cors" }).catch(() => {});
  byId("allow").addEventListener("click", () => answer(true));
  byId("refuse").addEventListener("click", () => answer(false));
} else finish("Bağlantı isteği yok", "Bu sayfa yalnızca Tekmil bir işe başlarken açılır.");

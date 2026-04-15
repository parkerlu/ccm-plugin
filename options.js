const keyEl = document.getElementById("key");
const modelEl = document.getElementById("model");
const saveBtn = document.getElementById("save");
const status = document.getElementById("status");

chrome.storage.local.get(["minimaxApiKey", "minimaxModel"]).then(({ minimaxApiKey, minimaxModel }) => {
  if (minimaxApiKey) keyEl.value = minimaxApiKey;
  if (minimaxModel) modelEl.value = minimaxModel;
});

saveBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({
    minimaxApiKey: keyEl.value.trim(),
    minimaxModel: modelEl.value.trim() || "MiniMax-M2.7-highspeed"
  });
  status.textContent = "Saved.";
  setTimeout(() => (status.textContent = ""), 1500);
});

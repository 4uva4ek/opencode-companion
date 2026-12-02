// Native webviews differ in their support for window.prompt and window.confirm.
function question(
  message: string,
  initial: string | null,
): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog"),
      form = document.createElement("form"),
      label = document.createElement("label"),
      input = document.createElement("input"),
      footer = document.createElement("footer");
    form.method = "dialog";
    label.textContent = message;
    if (initial !== null) {
      input.value = initial;
      label.append(input);
    }
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent =
      document.documentElement.lang === "ru" ? "Отмена" : "Cancel";
    cancel.onclick = () => dialog.close("cancel");
    const accept = document.createElement("button");
    accept.type = "submit";
    accept.textContent = "OK";
    accept.className = "primary";
    footer.append(cancel, accept);
    form.append(label, footer);
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener(
      "close",
      () => {
        resolve(dialog.returnValue === "ok" ? input.value : null);
        dialog.remove();
      },
      { once: true },
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      dialog.close("ok");
    };
    dialog.showModal();
    if (initial !== null) input.focus();
    else cancel.focus();
  });
}
export async function confirmAction(message: string) {
  return (await question(message, null)) !== null;
}
export const askText = (message: string, initial = "") =>
  question(message, initial);

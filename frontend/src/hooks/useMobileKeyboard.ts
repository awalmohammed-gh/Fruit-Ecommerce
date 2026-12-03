import { useEffect, useState } from "react";
import { phoneViewport } from "../components/navbar/navConfig";

const keyboardField = [
  "textarea:read-write",
  "input:read-write:not([inputmode=none])",
  "[contenteditable]:read-write",
].join(", ");

export function useMobileKeyboard(enabled: boolean) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;
    const phone = window.matchMedia(phoneViewport);
    let frame = 0;
    const measure = () => {
      const editing = document.activeElement?.closest(keyboardField);
      const obscured = document.documentElement.clientHeight - viewport.height * viewport.scale;
      setOpen(phone.matches && !!editing && obscured > 120);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    viewport.addEventListener("resize", schedule);
    phone.addEventListener("change", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      phone.removeEventListener("change", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
    };
  }, [enabled]);

  return enabled && open;
}

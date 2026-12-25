/**
 * CopyLink: a private link in a box with a button to copy it, for a message or a call. Module: pages/admin/brands.
 * Used by PayLinkBox and ResultsLinkBox. Props: link, name ("Payment link").
 */
import { CopyIcon } from "lucide-react";
import ui from "../../../components/admin/ui.module.css";
import toast from "../../../components/toast/toast";
import styles from "./brands.module.css";

export default function CopyLink({ link, name }: { link: string; name: string }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast.success(`${name} copied`); }
    catch { toast.error("Couldn't copy. Select the link and copy it yourself."); }
  };
  return (
    <div className={styles.payLink}>
      <input className={ui.input} readOnly value={link} aria-label={name} onFocus={(event) => event.target.select()} />
      <button type="button" className={`${ui.button} ${ui.secondary}`} onClick={() => { void copy(); }}><CopyIcon aria-hidden="true" /> Copy</button>
    </div>
  );
}

/**
 * UserAvatar: the signed-in shopper's photo, or their initial when there is none or it fails to load. Module:
 * components/navbar. Props: name, avatar, className. Cloudinary photos are fetched at 176px, enough for every size used.
 */
import { useState } from "react";
import { sizedImage } from "../../utils/links";

// Avatars are drawn at 32–88px; an uploaded photo can be up to 5 MB, so Cloudinary photos are fetched at 176px.
const UserAvatar = ({ name, avatar = "", className = "size-8 text-ui-label" }: { name: string; avatar?: string; className?: string }) => {
  const [failedUrl, setFailedUrl] = useState("");
  return <div className={`rounded-full bg-green-950 text-white flex-center font-semibold shrink-0 overflow-hidden ${className}`}>
    {avatar && avatar !== failedUrl ? <img src={sizedImage(avatar, 176)} alt="" referrerPolicy="no-referrer" decoding="async" className="size-full object-cover" onError={() => setFailedUrl(avatar)} /> : name.trim().charAt(0).toUpperCase()}
  </div>;
};
export default UserAvatar;

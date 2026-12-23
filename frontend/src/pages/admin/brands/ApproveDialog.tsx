/**
 * ApproveDialog: the Super Admin's yes to a brand's request. Module: pages/admin/brands. Used by RequestsTab.
 * It shows the advert as shoppers will see it and asks only for what the brand left open: the package (when it asked for
 * help), the price (while the package has none), the pictures (when GreenFarm designs them), where it leads, and
 * another start when its own has passed. Approving makes the brand and its campaign and emails the payment link; the
 * advert then runs by itself once it is paid. The server checks everything again.
 * Props: request, settings, brands (to warn when the name is already used by someone else), onClose, onChanged.
 */
import { useState } from "react";
import FormDialog, { NumberField, RadioList, TextField } from "../../../components/admin/FormDialog";
import Modal from "../../../components/admin/Modal";
import { Notice } from "../../../components/admin/States";
import ui from "../../../components/admin/ui.module.css";
import { brandsApi, PHONE_PICTURE, placeName, WIDE_PICTURE, type ApproveInput, type Brand, type BrandSettings, type Enquiry, type PayLinkAnswer } from "../../../frontApisRoute/brands";
import { useSubmit } from "../../../hooks/useSubmit";
import { cedis, moment, priceOf, startOf } from "../../../utils/brandTimes";
import pages from "../pages.module.css";
import ImageField from "../settings/ImageField";
import AdvertPreview from "./AdvertPreview";
import PayLinkBox from "./PayLinkBox";
import StartFields from "./StartFields";

const sameName = (one: string, two: string) => one.trim().replace(/\s+/g, " ").toLowerCase() === two.trim().replace(/\s+/g, " ").toLowerCase();
interface ApproveDialogProps { request: Enquiry; settings: BrandSettings; brands: Brand[]; onClose: () => void; onChanged: () => void }

export default function ApproveDialog({ request, settings, brands, onClose, onChanged }: ApproveDialogProps) {
  const [opened] = useState(Date.now);
  const own = !!request.package, passed = !request.startsAt || Date.parse(request.startsAt) <= opened;
  const makePicture = !!request.design || (!request.picture && !request.phonePicture);
  const [form, setForm] = useState({ package: request.package || "", price: "", link: request.website, wide: "", phone: "", moving: passed, day: passed ? "" : request.startsAt!.slice(0, 10), time: request.startsAt?.slice(11, 16) ?? "08:00" });
  const [uploads, setUploads] = useState({ wide: false, phone: false });
  const [answer, setAnswer] = useState<PayLinkAnswer | null>(null);
  const { busy, error, submit } = useSubmit("Unable to approve the advert");
  const set = (patch: Partial<typeof form>) => setForm((previous) => ({ ...previous, ...patch }));
  const pack = settings.packages.find((row) => row.key === form.package);
  const fixed = own ? request.price ?? null : pack ? priceOf(pack.price || null, !!request.design, settings.designFee || null) : null;
  const days = own ? request.days! : pack?.days ?? 0, places = own ? request.places : pack?.places ?? [];
  const wide = makePicture ? form.wide || form.phone : request.picture || request.phonePicture!, phone = makePicture ? form.phone || form.wide : request.phonePicture || request.picture!;
  const start = startOf(form.day, form.time), uploading = uploads.wide || uploads.phone;
  const taken = brands.find((brand) => sameName(brand.name, request.company)), other = taken && taken.email.toLowerCase() !== request.email.toLowerCase() ? taken : null;
  const ready = !!pack && !!start && !!wide && !!form.link.trim() && (fixed !== null || Number(form.price) >= 1) && !uploading;

  if (answer) return (
    <Modal open title="Approved" description={request.company} onClose={onClose} footer={<button type="button" className={`${ui.button} ${ui.primary}`} onClick={onClose}>Done</button>}>
      <div className={pages.stack16}>
        <PayLinkBox link={answer.link} emailed={answer.emailed} email={request.email} />
        <p className={ui.cellSecondary}>The brand has 3 days to pay. Once it has paid, the advert shows by itself. You don't need to do anything.</p>
      </div>
    </Modal>
  );

  const save = () => {
    const input: ApproveInput = {
      link: form.link.trim(), ...(!own && { package: form.package }), ...(fixed === null && { price: Number(form.price) }), ...(form.moving && { start }),
      ...(makePicture && { wideImage: form.wide, phoneImage: form.phone }),
    };
    void submit(() => brandsApi.approveEnquiry(request._id, input), (result) => { setAnswer(result); onChanged(); });
  };
  return (
    <FormDialog wide title={`Approve ${request.company}?`} submitLabel={uploading ? "Uploading…" : "Approve and ask to pay"} busy={busy} error={error} disabled={!ready} onClose={onClose} onSubmit={save}
      description="The brand gets a private payment link by email. The advert shows by itself once it is paid.">
      {other && <Notice tone="warning">There is already a brand called {other.name} with another email address ({other.email}). Approve only if you know this is the same business; the payment link goes to {request.email}.</Notice>}
      {makePicture && <>
        {request.design && <Notice tone="info">This brand asked GreenFarm to design its picture. Add the finished one here.</Notice>}
        <ImageField folder="brands" label="Wide picture (computers and tablets)" value={form.wide} onChange={(value) => set({ wide: value })} recommended={WIDE_PICTURE} uploadedHint="Added to this advert when you approve." onBusy={(value) => setUploads((previous) => ({ ...previous, wide: value }))} />
        <ImageField folder="brands" label="Phone picture" value={form.phone} onChange={(value) => set({ phone: value })} recommended={PHONE_PICTURE} uploadedHint="Added to this advert when you approve." note="With only one picture, it is fitted to both sizes without cutting it." onBusy={(value) => setUploads((previous) => ({ ...previous, phone: value }))} />
      </>}
      <AdvertPreview wideImage={wide} phoneImage={phone} alt={request.message.slice(0, 160)} brand={request.company} />
      {!own && <RadioList label="Package (the brand asked you to choose)" value={form.package} onChange={(value) => set({ package: value })} disabled={busy}
        choices={settings.packages.map((row) => ({ value: row.key as string, label: `${row.name}, ${row.days} days${row.price ? `, ${cedis(row.price)}` : ""}`, hint: row.places.map(placeName).join(", ") }))} />}
      <dl className={pages.factList}>
        {own && <div><dt>Package</dt><dd>{request.packageName}, {days} days</dd></div>}
        {places.length > 0 && <div><dt>Where</dt><dd>{places.map(placeName).join(", ")}</dd></div>}
        {fixed !== null && <div><dt>Price</dt><dd>{cedis(fixed)}{request.design && " with our design"}</dd></div>}
        {!form.moving && <div><dt>Starts</dt><dd>{moment(`${start}:00Z`)} <button type="button" className={`${ui.button} ${ui.ghost} ${ui.small}`} disabled={busy} onClick={() => set({ moving: true })}>Change</button></dd></div>}
      </dl>
      {fixed === null && pack && <NumberField label="Price" unit="GHS" value={form.price} onChange={(price) => set({ price })} disabled={busy} hint={`For all the days${request.design ? ", with our design" : ""}. This package has no ${request.design && pack.price ? "design price" : "price"} yet, so type the one you want.`} />}
      {form.moving && <>
        {passed && request.startsAt && <Notice tone="warning">The start the brand chose, {moment(request.startsAt)}, has passed. Choose another one.</Notice>}
        <StartFields day={form.day} time={form.time} days={days} disabled={busy} onChange={set} />
      </>}
      <TextField label="Where it leads" value={form.link} onChange={(link) => set({ link })} max={500} disabled={busy} placeholder="https://" hint="The brand's own web page (https://…), or a page on this store such as /products." />
    </FormDialog>
  );
}

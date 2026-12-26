/**
 * BrandLanding (/promote-your-brand, 2026-12-24): the page a business reads before it asks to advertise. Module:
 * promoteBrand (brand advertising). First of two pages: here a business sees how it would look; then it chooses a plan on
 * /promote (pages/promote/Plans.tsx), where all the prices are. Linked from the home page's banner and "What we
 * offer", the seller page and the footer. Public, in the brands' own layout (layout/BrandRequestLayout.tsx).
 * The form comes after the plan: /promote-your-brand/start.
 *
 * The business types its name, or tries its own picture, and sees it in the example store (components/brands/
 * StoreStage.tsx) in each place and on both screens. Then: how it goes, the picture, and questions. Everything said here
 * follows BRAND_ADVERTISING.md; the limits of a picture come from the server.
 * State: the name, the picture (kept on the device; draft.ts carries both to the form), the place and the screen.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRightIcon, ImagePlusIcon, MonitorIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";
import PlaceButtons from "../../components/brands/PlaceButtons";
import StoreStage, { type StageDevice } from "../../components/brands/StoreStage";
import { PHONE_PICTURE, placeName, WIDE_PICTURE } from "../../frontApisRoute/brands";
import { usePlaceTour } from "../../hooks/usePlaceTour";
import { useUploadRule } from "../../hooks/useUploadRule";
import { NAME_MAX, shownName } from "../../utils/brandTour";
import { acceptOf, limitLabel, uploadProblem } from "../../utils/uploadRules";
import { readDraft, saveDraft } from "./draft";
import styles from "./BrandLanding.module.css";

const PLANS = "/promote?for=brand";
const SCREENS: { value: StageDevice; label: string; icon: typeof MonitorIcon | null }[] = [
  { value: "both", label: "Both", icon: null }, { value: "wide", label: "Computer", icon: MonitorIcon }, { value: "phone", label: "Phone", icon: SmartphoneIcon },
];
const STEPS = [
  { title: "Choose a plan and send your picture", text: "Pick the day and time it starts. If you have no picture, we can design one." },
  { title: "We check it", text: "If something has to change, we email you why, and you send it again." },
  { title: "You pay", text: "We email you a private link with the price. You have 3 days to pay, and your place is kept until then." },
  { title: "It shows by itself", text: "It starts on your day and stops after your last one. Nothing is renewed or charged by itself." },
];
const size = ({ width, height }: { width: number; height: number }) => `${width} × ${height}`;

/** Trying it out: the name, the picture, the place and the screen, beside the example store. */
function TryIt() {
  const [name, setName] = useState(() => readDraft().name);
  const [file, setFile] = useState(() => readDraft().picture);
  const [problem, setProblem] = useState("");
  const [device, setDevice] = useState<StageDevice>("both");
  const area = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), id = useId();
  const { place, moving, choose } = usePlaceTour(area);
  const rule = useUploadRule("brand-picture");
  const picture = useMemo(() => (file ? URL.createObjectURL(file) : ""), [file]);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]);
  useEffect(() => { saveDraft({ ...readDraft(), name: name.trim(), picture: file }); }, [name, file]);

  const pick = async (next: File | undefined) => {
    if (!next) return;
    let wrong = uploadProblem(next, rule);
    // A file can have a picture's name and still not open.
    if (!wrong) wrong = await createImageBitmap(next).then((image) => { image.close(); return ""; }, () => "We can't open this picture. Please try another one.");
    setProblem(wrong);
    if (!wrong) setFile(next);
  };
  const brand = shownName(name);

  return (
    <div className={styles.tryIt}>
      <div className={styles.controls}>
        <div className={styles.field}>
          <label htmlFor={`${id}-name`}>Your brand's name</label>
          <input id={`${id}-name`} value={name} maxLength={NAME_MAX} autoComplete="organization" placeholder="Type it here" onChange={(event) => setName(event.target.value)} />
        </div>
        <PlaceButtons place={place} moving={moving} onChoose={choose} hints />
        <div className={styles.field}>
          <span className={styles.label}>Your picture (optional)</span>
          <input ref={input} type="file" hidden accept={acceptOf(rule)} onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ""; }} />
          <div className={styles.pictureRow}>
            <button type="button" className={styles.quiet} onClick={() => input.current?.click()} aria-describedby={`${id}-note`}><ImagePlusIcon aria-hidden="true" />{file ? "Change picture" : "Try your picture"}</button>
            {file && <button type="button" className={styles.quiet} onClick={() => { setFile(null); setProblem(""); }}><Trash2Icon aria-hidden="true" />Remove</button>}
          </div>
          <p id={`${id}-note`} className={problem ? styles.problem : styles.note} role={problem ? "alert" : undefined}>{problem || "It stays on your device until you send the form."}</p>
        </div>
      </div>
      <div className={styles.show} ref={area}>
        <StoreStage place={place} name={brand} picture={picture} device={device} label={`Example: ${brand} on GreenFarm${place ? `, ${placeName(place).toLowerCase()}` : ""}`} />
        <div className={styles.screens} role="group" aria-label="Screen">
          {SCREENS.map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={device === value} onClick={() => setDevice(value)}>{Icon && <Icon aria-hidden="true" />}{label}</button>)}
        </div>
      </div>
    </div>
  );
}

export default function BrandLanding() {
  const rule = useUploadRule("brand-picture");
  return (
    <div className={styles.page}>
      <section className={styles.lead} aria-labelledby="brand-title">
        <div className={styles.inner}>
          <header className={styles.head}>
            <h1 id="brand-title">See your brand on GreenFarm</h1>
            <p>Type your name and watch where shoppers will see you. If you like it, choose a plan and send us your picture. You don't need to sell here.</p>
          </header>
          <TryIt />
          <div className={styles.leadLinks}>
            <Link to={PLANS} className={styles.primary}>See plans and prices<ArrowRightIcon aria-hidden="true" /></Link>
            <a href="#how" className={styles.textLink}>How it goes</a>
          </div>
        </div>
      </section>

      <section className={styles.inner} id="how" aria-labelledby="how-title">
        <h2 id="how-title">How it goes</h2>
        <ol className={styles.steps}>{STEPS.map(({ title, text }) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ol>
      </section>

      <section className={`${styles.inner} ${styles.pictures}`} aria-labelledby="picture-title">
        <div>
          <h2 id="picture-title">The picture to send</h2>
          <p>A picture or a moving GIF. {limitLabel(rule)}. If you have only one, we fit it to both shapes and never cut it.</p>
        </div>
        <div className={styles.shapes}>
          <p className={styles.wideShape}><strong>Computers and tablets</strong><span>{size(WIDE_PICTURE)}</span></p>
          <p className={styles.phoneShape}><strong>Phones</strong><span>{size(PHONE_PICTURE)}</span></p>
        </div>
      </section>

      <section className={styles.inner} id="questions" aria-labelledby="questions-title">
        <h2 id="questions-title">Good to know</h2>
        <div className={styles.questions}>
          <details><summary>Will shoppers know it is an advert?</summary><p>Yes. Every paid picture says "Advertisement" with your brand's name, so people can trust what they see.</p></details>
          <details><summary>What happens when someone taps it?</summary><p>They go to the website or page you give us: your own site, Facebook, Instagram or WhatsApp. It opens in a new tab.</p></details>
          <details><summary>Will other brands be in the same place?</summary><p>Maybe. A few brands can share a place, and then you take turns: each time a page opens, the next one shows.</p></details>
          <details><summary>Do you promise how many people see it?</summary><p>No. You pay for the days it shows, not for views or taps.</p></details>
          <details><summary>I already sell on GreenFarm. Is this for me?</summary><p>It can be, but you can also promote your products and your store with a boost. <Link to="/promote?for=product">See the plans for sellers</Link>.</p></details>
        </div>
      </section>

      <section className={styles.last} aria-labelledby="last-title">
        <div className={styles.inner}>
          <h2 id="last-title">Ready to show your brand?</h2>
          <p>You pay only after we have approved your picture.</p>
          <Link to={PLANS} className={styles.primary}>See plans and prices<ArrowRightIcon aria-hidden="true" /></Link>
        </div>
      </section>
    </div>
  );
}

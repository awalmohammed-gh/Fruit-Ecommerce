/**
 * The customer's account settings pages (/account/:section). Feature: customer account.
 * /account itself is the list of account pages on phones (pages/AccountHome.tsx) and goes to Profile on wider screens;
 * older ?tab= links go to their section. SettingsPage shows one section: profile, account details, security,
 * preferences, notifications, or Help & support.
 * Help & support shows the store's phone, email and address from Admin → Settings (useStoreContact), the same
 * details as the footer; it used to show leftover template placeholders.
 */
import { lazy, Suspense } from 'react';
import { Link, Navigate, useLocation, useOutletContext } from 'react-router-dom';
import { Mail, MapPin, Phone } from 'lucide-react';
import ProfileSettings from '../components/settings/ProfileSettings';
import SecuritySettings from '../components/settings/SecuritySettings';
import PreferenceSettings from '../components/settings/PreferenceSettings';
import type { AccountOutlet } from '../layout/CustomerAccountLayout';
import type { AuthUser } from '../frontApisRoute/auth';
import { usePhone } from '../hooks/usePhone';
import { useStoreContact } from '../hooks/useSiteContent';
import { settingsSections, type SettingsSection } from '../utils/customerAccountRoutes';
import AccountHome from './AccountHome';
import s from '../components/settings/settings.module.css';

// Push notifications on this device: only downloaded when the Notifications section opens.
const PushSettings = lazy(() => import('../components/notifications/PushSettings'));

function AccountDetails({ user }: { user: AuthUser }) {
  const details = [
    ['Full name', user.fullName],
    ['Email address', user.email],
    ['Phone number', user.phone || 'Not added'],
    ['Member since', new Date(user.createdAt).toLocaleDateString('en-GH', {
      timeZone: 'Africa/Accra', day: 'numeric', month: 'long', year: 'numeric',
    })],
  ];

  return <>
    <dl className={s.details}>
      {details.map(([label, value]) => <div key={label} className={s.detail}><dt>{label}</dt><dd>{value}</dd></div>)}
      <div className={s.detail}>
        <dt>Account status</dt><dd><span className={s.status}>{user.isActive ? 'Active' : 'Inactive'}</span></dd>
      </div>
    </dl>
    <div className={s.actions}>
      <p className={s.hint}>Your sign-in email is fixed for this account.</p>
      <Link className={s.button} to="/account/profile">Edit profile</Link>
    </div>
  </>;
}

/** Help & support: how to reach GreenFarm, with the phone and email as tap-to-call and tap-to-email links. */
function HelpDetails() {
  const { phone, email, address } = useStoreContact();
  return <div className={s.details}>
    <div className={s.detail}><Phone size={18} aria-hidden="true" /><p><a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{phone}</a></p></div>
    <div className={s.detail}><Mail size={18} aria-hidden="true" /><p><a href={`mailto:${email}`}>{email}</a></p></div>
    <div className={s.detail}><MapPin size={18} aria-hidden="true" /><p>{address}</p></div>
  </div>;
}

function SettingsPage({ section }: { section: SettingsSection }) {
  const { user, onState, revision } = useOutletContext<AccountOutlet>();
  const { key } = useLocation();

  return <section className={s.panel} aria-labelledby="settings-title">
    <header className={s.intro}>
      <h1 id="settings-title">{section.label}</h1>
      <p>{section.description}</p>
    </header>
    <div className={s.body} key={`${key}:${revision}`}>
      {section.key === 'profile' && <ProfileSettings user={user} onState={onState} />}
      {section.key === 'account' && <AccountDetails user={user} />}
      {section.key === 'security' && <SecuritySettings onState={onState} />}
      {section.key === 'preferences' && <PreferenceSettings user={user} onState={onState} />}
      {section.key === 'notifications' && <>
        <PreferenceSettings user={user} onState={onState} notifications />
        <Suspense fallback={null}><PushSettings account="customer" group="shopping" /></Suspense>
      </>}
      {section.key === 'help' && <HelpDetails />}
    </div>
  </section>;
}

export default function MyAccount({ section }: { section?: SettingsSection }) {
  const { search, hash } = useLocation();
  const phone = usePhone();
  if (section) return <SettingsPage section={section} />;

  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const destination = settingsSections.find(({ key }) => key === (tab === 'password' ? 'security' : tab));
  if (phone && !destination) return <AccountHome />;
  params.delete('tab');
  return <Navigate replace to={{ pathname: `/account/${destination?.key ?? 'profile'}`, search: params.toString(), hash }} />;
}

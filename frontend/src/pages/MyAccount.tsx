import { Link, Navigate, useLocation, useOutletContext } from 'react-router-dom';
import ProfileSettings from '../components/settings/ProfileSettings';
import SecuritySettings from '../components/settings/SecuritySettings';
import PreferenceSettings from '../components/settings/PreferenceSettings';
import type { AccountOutlet } from '../layout/CustomerAccountLayout';
import type { AuthUser } from '../frontApisRoute/auth';
import { footerData } from '../assets/assets';
import { settingsSections, type SettingsSection } from '../utils/customerAccountRoutes';
import s from '../components/settings/settings.module.css';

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
      {section.key === 'notifications' && <PreferenceSettings user={user} onState={onState} notifications />}
      {section.key === 'help' && <div className={s.details}>
        {footerData.contact.map(({ icon: Icon, text }) => <div key={text} className={s.detail}>
          <Icon size={18} aria-hidden="true" /><p>{text}</p>
        </div>)}
      </div>}
    </div>
  </section>;
}

export default function MyAccount({ section }: { section?: SettingsSection }) {
  const { search, hash } = useLocation();
  if (section) return <SettingsPage section={section} />;

  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const destination = settingsSections.find(({ key }) => key === (tab === 'password' ? 'security' : tab));
  params.delete('tab');
  return <Navigate replace to={{ pathname: `/account/${destination?.key ?? 'profile'}`, search: params.toString(), hash }} />;
}

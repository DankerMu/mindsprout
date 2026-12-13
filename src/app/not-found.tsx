import { LibraryLink, StatusLayout } from '../components/StatusLayout';

// The app's own page for every unmatched URL (design D12, the 找不到页面 row; spec page-states
// "Unknown routes show a localized not-found page"). It reads no session and shows no session
// menu, so it is the same for every visitor; who reaches it is decided by the account-auth proxy.
export default function NotFound() {
  return (
    <main>
      <StatusLayout
        heading="找不到页面"
        sentence="链接可能有误，或页面已被移除。"
        action={<LibraryLink />}
      />
    </main>
  );
}

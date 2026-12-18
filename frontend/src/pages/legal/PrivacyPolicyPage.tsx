import { LegalLayout, type LegalSectionLink } from '@/components/layout/LegalLayout'
import { Separator } from '@/components/ui/separator'

const SECTIONS: LegalSectionLink[] = [
  { id: 'information-collected', label: 'Information collected' },
  { id: 'how-we-use-data', label: 'How we use data' },
  { id: 'realtime-and-chat', label: 'Real-time presence & chat' },
  { id: 'storage-and-security', label: 'Storage & security' },
  { id: 'export-and-deletion', label: 'Export & deletion' },
  { id: 'contact', label: 'Contact & updates' },
]

export function PrivacyPolicyPage() {
  return (
    <LegalLayout
      title="Privacy Policy"
      subtitle="How OnBoardme collects, processes, and safeguards account credentials, team documentation, uploaded files, and real-time collaboration data."
      docCode="LEGAL-PRIVACY"
      effectiveDate="2026-12-01"
      version="v1.0"
      sections={SECTIONS}
    >
      <section aria-labelledby="information-collected">
        <h2 id="information-collected" className="text-base font-semibold">
          1. Information we collect
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          When you register and use OnBoardme, we store only the information required to operate the
          internal knowledge base and team collaboration features:
        </p>
        <div className="mt-3 overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
          <div className="grid grid-cols-[160px_1fr] border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
            <span>Category</span>
            <span>Data stored</span>
          </div>
          {[
            ['Account identity', 'Username, email address, hashed password, role, and optional avatar image.'],
            ['Knowledge base', 'Articles, categories, tags, comments, version metadata, and uploaded file attachments.'],
            ['Social & chat', 'Friend connections, direct messages, notification items, and online presence state.'],
            ['API & diagnostics', 'Hashed API keys, request timestamps, and operational health metrics.'],
          ].map(([category, detail]) => (
            <div
              key={category}
              className="grid grid-cols-[160px_1fr] gap-3 border-b border-zinc-100 px-3 py-2.5 text-sm last:border-0 dark:border-zinc-800"
            >
              <span className="font-mono text-xs text-zinc-800 dark:text-zinc-200">{category}</span>
              <span className="text-zinc-600 dark:text-zinc-400">{detail}</span>
            </div>
          ))}
        </div>
      </section>

      <Separator />

      <section aria-labelledby="how-we-use-data">
        <h2 id="how-we-use-data" className="text-base font-semibold">
          2. How we use data
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Collected data is used strictly to authenticate sessions with signed JWT tokens, enforce
          role-based permissions (<code className="font-mono text-xs">Member</code>,{' '}
          <code className="font-mono text-xs">Moderator</code>,{' '}
          <code className="font-mono text-xs">Admin</code>), deliver search and filtering over
          articles, and route notifications between workspace members. OnBoardme does not sell
          personal data or share workspace contents with third-party advertising networks.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="realtime-and-chat">
        <h2 id="realtime-and-chat" className="text-base font-semibold">
          3. Real-time presence and direct messaging
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          OnBoardme uses authenticated SignalR WebSocket connections to broadcast live article
          comments, friend online status indicators, and direct chat messages. Your online status is
          visible to connected workspace members while you maintain an active session and resets
          when you disconnect or sign out.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="storage-and-security">
        <h2 id="storage-and-security" className="text-base font-semibold">
          4. Storage and security controls
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Passwords are never stored in plaintext and are protected using salted cryptographic
          hashing. All authenticated API endpoints require a valid Bearer JWT token, and public API
          keys are scoped and revocable at any time from the API Keys management view.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="export-and-deletion">
        <h2 id="export-and-deletion" className="text-base font-semibold">
          5. Data export and account deletion
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Authorized users may export knowledge base records in JSON or CSV format using the Import /
          Export tool. You may request profile updates, credential rotation, or account removal
          through your workspace administrator at any time.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="contact">
        <h2 id="contact" className="text-base font-semibold">
          6. Contact and policy updates
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Material updates to this policy are tracked by version number and effective date at the
          top of this document. For privacy inquiries regarding your workspace instance, contact
          your workspace administrator.
        </p>
      </section>
    </LegalLayout>
  )
}

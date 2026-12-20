import { LegalLayout, type LegalSectionLink } from '@/components/layout/LegalLayout'
import { Separator } from '@/components/ui/separator'

const SECTIONS: LegalSectionLink[] = [
  { id: 'acceptance', label: 'Acceptance of terms' },
  { id: 'accounts-and-roles', label: 'Accounts & roles' },
  { id: 'acceptable-use', label: 'Acceptable use' },
  { id: 'content-and-uploads', label: 'Content & uploads' },
  { id: 'api-access', label: 'Public API usage' },
  { id: 'availability', label: 'Availability & liability' },
]

export function TermsOfServicePage() {
  return (
    <LegalLayout
      title="Terms of Service"
      subtitle="Rules and responsibilities governing access to OnBoardme documentation, collaboration tools, file attachments, and API endpoints."
      docCode="LEGAL-TERMS"
      effectiveDate="2026-12-01"
      version="v1.0"
      sections={SECTIONS}
    >
      <section aria-labelledby="acceptance">
        <h2 id="acceptance" className="text-base font-semibold">
          1. Acceptance of terms
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          By registering an account or accessing an OnBoardme workspace, you agree to comply with
          these Terms of Service and the accompanying Privacy Policy. If you do not agree to these
          terms, discontinue use of the platform.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="accounts-and-roles">
        <h2 id="accounts-and-roles" className="text-base font-semibold">
          2. Accounts and role permissions
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          You are responsible for safeguarding your account password, JWT session tokens, and any
          issued API keys. Workspace capabilities depend on your assigned role (
          <code className="font-mono text-xs">Member</code>,{' '}
          <code className="font-mono text-xs">Moderator</code>, or{' '}
          <code className="font-mono text-xs">Admin</code>). Do not share credentials or attempt to
          bypass authorization boundaries.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="acceptable-use">
        <h2 id="acceptable-use" className="text-base font-semibold">
          3. Acceptable use
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          OnBoardme is intended for lawful internal engineering documentation, onboarding workflows,
          and team communication. Users must not:
        </p>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          <li>Upload malicious executables, unauthorized secrets, or content violating applicable law.</li>
          <li>Attempt to disrupt service availability, scrape restricted endpoints, or abuse rate limits.</li>
          <li>Impersonate other workspace members or forge audit metadata.</li>
        </ul>
      </section>

      <Separator />

      <section aria-labelledby="content-and-uploads">
        <h2 id="content-and-uploads" className="text-base font-semibold">
          4. Workspace content and file attachments
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Articles, comments, and attachments published to the workspace remain the property of your
          organization or their respective authors. Administrators may edit, archive, or delete any
          article, comment, attachment, or account, and assign workspace roles. Moderators may remove
          comments on published articles to keep discussions constructive and compliant.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="api-access">
        <h2 id="api-access" className="text-base font-semibold">
          5. Public API, uploads, and import/export usage
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Programmatic access via Public API keys (<code className="font-mono text-xs">X-API-Key</code>)
          is subject to per-key fixed-window rate limits (default{' '}
          <code className="font-mono text-xs">60 req/min</code>). Keys suspected of compromise must
          be revoked immediately from the Public API Keys page. Uploaded article attachments (max{' '}
          <code className="font-mono text-xs">10 MB</code>), profile avatars (max{' '}
          <code className="font-mono text-xs">2 MB</code>), and bulk JSON/CSV imports must conform
          to platform format and schema validation rules.
        </p>
      </section>

      <Separator />

      <section aria-labelledby="availability">
        <h2 id="availability" className="text-base font-semibold">
          6. Service availability and limitation of liability
        </h2>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          OnBoardme is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis.
          While we maintain health monitoring and database backups for self-hosted deployments,
          workspace operators remain responsible for backup retention and access governance within
          their own infrastructure.
        </p>
      </section>
    </LegalLayout>
  )
}

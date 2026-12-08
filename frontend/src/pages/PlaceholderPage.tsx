import { useLocation, useParams } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'

export interface PlaceholderPageProps {
  title: string
  description: string
  slice: string
  ticketIds: string[]
}

export function PlaceholderPage({
  title,
  description,
  slice,
  ticketIds,
}: PlaceholderPageProps) {
  const location = useLocation()
  const params = useParams()

  return (
    <section className="mx-auto w-full max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-4 dark:border-zinc-800">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{description}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant="outline" className="font-mono text-[11px] font-normal">
            {slice}
          </Badge>
          {ticketIds.map((ticket) => (
            <Badge key={ticket} variant="secondary" className="font-mono text-[11px] font-normal">
              {ticket}
            </Badge>
          ))}
        </div>
      </div>

      <div className="mt-6 rounded-md border border-dashed border-zinc-200 bg-zinc-50/50 p-6 dark:border-zinc-800 dark:bg-zinc-900/30">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-zinc-500">
          <span>ROUTE</span>
          <span className="rounded-sm border border-zinc-200 bg-white px-1.5 py-0.5 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
            {location.pathname}
            {location.search}
          </span>
          {params.id && (
            <>
              <span>PARAM:ID</span>
              <span className="rounded-sm border border-zinc-200 bg-white px-1.5 py-0.5 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                {params.id}
              </span>
            </>
          )}
        </div>
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          This route is wired into the authenticated workspace shell and scheduled for implementation
          in <span className="font-medium text-zinc-900 dark:text-zinc-100">{slice}</span>.
        </p>
      </div>
    </section>
  )
}

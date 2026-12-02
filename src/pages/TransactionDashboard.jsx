import { useEffect, useMemo, useState } from 'react'
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { resolveRange, DEFAULT_RANGE, rangeLabel } from '../lib/dateRange.js'
import { dashboardApi, transactionsApi, rangeParams } from '../lib/api.js'
import { useApi } from '../lib/useApi.js'
import { fmtNum, fmtHour, fmtTime, fmtDate, fmtDateTime, fmtDuration, fmtBaht, fmtPct } from '../lib/format.js'
import RangePicker from '../components/RangePicker.jsx'
import StatCard from '../components/StatCard.jsx'
import ChartTooltip from '../components/ChartTooltip.jsx'
import { Panel, Donut, DonutLegend, DataTable, ProgressRow } from '../components/ui.jsx'
import { AsyncState, ErrorState, Loading } from '../components/AsyncState.jsx'
import { IconArrowIn, IconArrowOut, IconUsers, IconClock, IconSearch, IconTrendUp, IconCar, IconMoon } from '../components/icons.jsx'
import { useLang } from '../lib/i18n.jsx'
import { useSite } from '../lib/siteContext.jsx'
import './dashboard.css'

const C_IN = 'var(--good)'
const C_OUT = 'var(--danger)'
const C_MEMBER = 'var(--series-4)'
const C_VISITOR = 'var(--series-1)'
const C_NIGHT_MEMBER = 'var(--series-5)'
const C_NIGHT_VISITOR = 'var(--series-2)'

const EMPTY_STATS = { entries: 0, exits: 0, inside: 0, peakHour: '00:00', exitedPct: 0, members: 0, visitors: 0, peakAccumulated: 0, netFlow: 0 }
const EMPTY_NIGHT = { total: 0, member: 0, visitor: 0, memberPct: 0, visitorPct: 0, stillInside: 0, fees: 0, avgDurationMin: 0, memberAvgMin: 0, visitorAvgMin: 0, pctOfEntries: 0 }

// Transaction and Vehicle dashboards in one page. Exits are counted on the exit
// time (as the back-office in/out report does) everywhere on the page.

export default function TransactionDashboard() {
  const { t } = useLang()
  const { label: siteLabel } = useSite()
  const [range, setRange] = useState(DEFAULT_RANGE)
  const bounds = useMemo(() => resolveRange(range), [range])
  const params = useMemo(() => rangeParams(bounds), [bounds])

  const query = useApi((signal) => dashboardApi.transactions(params, signal), [JSON.stringify(params)])
  const data = query.data

  // Traffic can be read by hour of day or day by day — long ranges default to
  // the daily view, where a 24-hour profile says very little.
  const [grain, setGrain] = useState('hour')
  const byDay = grain === 'day'

  const s = data?.stats ?? EMPTY_STATS
  const cards = data?.cardTypes ?? { member: 0, visitor: 0 }
  const trafficData = (byDay ? data?.dailyTraffic : data?.hourlyTraffic) ?? []
  const periods = data?.hourlyTraffic ?? []
  const night = data?.overnight ?? EMPTY_NIGHT
  const nightDaily = data?.overnightDaily ?? []

  /* --- plate lookup ------------------------------------------------------
     A search hits the API rather than a client-side list, so it reaches every
     matching record in the window instead of only what a page happens to hold. */
  const [plateQuery, setPlateQuery] = useState('')
  const [plateType, setPlateType] = useState('all')
  const [term, setTerm] = useState('')

  // Debounced, so typing does not fire a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => setTerm(plateQuery.trim()), 350)
    return () => clearTimeout(id)
  }, [plateQuery])

  const searchParams = useMemo(
    () => rangeParams(bounds, { search: term, type: plateType, pageSize: 100, sortBy: 'entryTime', desc: true }),
    [bounds, term, plateType]
  )
  const search = useApi(
    (signal) => transactionsApi.list(searchParams, signal),
    [JSON.stringify(searchParams)],
    { enabled: term.length > 0 }
  )
  const plateHits = search.data?.items ?? []

  return (
    <>
      <div className="page-toolbar">
        <div>
          <div className="hint-label">{t('Vehicle Entry / Exit Overview')}</div>
          <div className="chips"><span className="chip">{siteLabel}</span><span className="chip">{t(rangeLabel(range))}</span></div>
        </div>
        <RangePicker value={range} onChange={setRange} />
      </div>

      {query.error && <ErrorState error={query.error} onRetry={query.reload} />}
      {query.loading && !data && <Loading />}

      <div className="stat-grid">
        <StatCard icon={IconArrowIn} tone="green" label="Total Entries" value={fmtNum(s.entries)} sub="Vehicles in" />
        <StatCard icon={IconArrowOut} tone="blue" label="Total Exits" value={fmtNum(s.exits)} sub="Vehicles out" />
        <StatCard icon={IconUsers} tone="amber" label="Currently Inside" value={fmtNum(s.inside)} sub="Not yet exited" />
        <StatCard icon={IconClock} tone="violet" label="Peak Hour" value={s.peakHour} sub="Busiest entry hour" />
      </div>

      <div className="stat-grid cols-3">
        <StatCard icon={IconTrendUp} tone="amber" label="Peak Accumulated" value={fmtNum(s.peakAccumulated)} sub="Max concurrent" />
        <StatCard icon={IconCar} tone={s.netFlow >= 0 ? 'green' : 'red'} valueClass={s.netFlow < 0 ? 'money-red' : ''} label="Net Flow" value={fmtNum(s.netFlow)} sub="In − Out" />
        <StatCard icon={IconMoon} tone="violet" label="Overnight Vehicles" value={fmtNum(night.total)} sub="Stays crossing midnight" />
      </div>

      <Panel title="Status Breakdown" sub="Exit completion of entries">
        <div className="prog-list">
          <ProgressRow label="Exited Successfully" value={`${fmtNum(s.exits)} · ${s.exitedPct}%`} pct={s.exitedPct} color="var(--good)" />
          <ProgressRow label="Not Exited (inside)" value={`${fmtNum(s.inside)} · ${100 - s.exitedPct}%`} pct={100 - s.exitedPct} color="var(--warn)" />
        </div>
      </Panel>

      <div className="grid-2">
        <Panel
          title={byDay ? 'Daily Traffic' : 'Hourly Traffic'}
          sub={byDay ? 'Entries vs exits by day' : 'Entries vs exits by hour'}
          right={
            <div className="panel-filters">
              <div className="segmented small" role="tablist" aria-label={t('Traffic grain')}>
                <button role="tab" aria-selected={!byDay} className={!byDay ? 'active' : ''} onClick={() => setGrain('hour')}>{t('By hour')}</button>
                <button role="tab" aria-selected={byDay} className={byDay ? 'active' : ''} onClick={() => setGrain('day')}>{t('By day')}</button>
              </div>
              <div className="legend"><span><i style={{ background: C_IN }} /> {t('Entries')}</span><span><i style={{ background: C_OUT }} /> {t('Exits')}</span></div>
            </div>
          }
        >
          <AsyncState query={query} height={320}>
            {() => (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={trafficData} margin={{ top: 6, right: 8, left: -8, bottom: 0 }} barGap={2}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  {byDay ? (
                    <XAxis dataKey="day" tickFormatter={(d) => fmtDate(`${d}T00:00:00`)} tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} minTickGap={24} />
                  ) : (
                    <XAxis dataKey="hour" tickFormatter={fmtHour} tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} interval={1} />
                  )}
                  <YAxis tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={false} width={40} tickFormatter={(v) => fmtNum(v)} />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-inset)' }}
                    content={
                      <ChartTooltip
                        labelFormatter={byDay ? (d) => fmtDate(`${d}T00:00:00`, { day: '2-digit', month: 'short', year: 'numeric' }) : fmtHour}
                        valueFormatter={(v) => `${fmtNum(v)} cars`}
                      />
                    }
                  />
                  <Bar dataKey="entries" name="Entries" fill={C_IN} radius={[4, 4, 0, 0]} maxBarSize={byDay ? 22 : 14} />
                  <Bar dataKey="exits" name="Exits" fill={C_OUT} radius={[4, 4, 0, 0]} maxBarSize={byDay ? 22 : 14} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </AsyncState>
        </Panel>

        <Panel title="Card Types" sub="Member vs visitor entries">
          <div className="donut-block">
            <Donut
              segments={[
                { label: 'Member', value: cards.member, color: C_MEMBER },
                { label: 'Visitor', value: cards.visitor, color: C_VISITOR },
              ]}
              centerTop={fmtNum(cards.member + cards.visitor)}
              centerSub={t('entries')}
            />
            <DonutLegend items={[
              { label: 'Member', value: fmtNum(cards.member), color: C_MEMBER },
              { label: 'Visitor', value: fmtNum(cards.visitor), color: C_VISITOR },
            ]} />
          </div>
        </Panel>
      </div>

      <Panel title="Accumulated Trend" sub="Vehicles inside over time">
        <AsyncState query={query} height={300}>
          {(d) => (
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={d.occupancy ?? []} margin={{ top: 6, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="t" tickFormatter={(v) => fmtDate(v)} tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} minTickGap={40} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={false} width={44} />
                <Tooltip cursor={{ stroke: 'var(--border-strong)' }} content={<ChartTooltip labelFormatter={(v) => new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} valueFormatter={(v) => `${fmtNum(v)} inside`} />} />
                <Line type="monotone" dataKey="acc" name="Accumulated" stroke="var(--series-4)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </AsyncState>
      </Panel>

      <div className="grid-2">
        <Panel
          title="Overnight Parking Summary"
          sub="Vehicles left overnight, member vs visitor"
          right={<span className="chip">{fmtPct(night.pctOfEntries)} {t('of all entries')}</span>}
        >
          <div className="donut-block">
            <Donut
              segments={[
                { label: 'Member', value: night.member, color: C_NIGHT_MEMBER },
                { label: 'Visitor', value: night.visitor, color: C_NIGHT_VISITOR },
              ]}
              centerTop={fmtNum(night.total)}
              centerSub={t('vehicles')}
            />
            <DonutLegend items={[
              { label: `${t('Member')} · ${fmtPct(night.memberPct)}`, value: fmtNum(night.member), color: C_NIGHT_MEMBER },
              { label: `${t('Visitor')} · ${fmtPct(night.visitorPct)}`, value: fmtNum(night.visitor), color: C_NIGHT_VISITOR },
            ]} />
          </div>

          <DataTable
            columns={[
              { key: 'group', label: 'Card Type' },
              { key: 'vehicles', label: 'Vehicles', align: 'right' },
              { key: 'share', label: 'Share', align: 'right' },
              { key: 'avg', label: 'Avg Stay', align: 'right' },
            ]}
            rows={[
              { _key: 'm', group: t('Member'), vehicles: fmtNum(night.member), share: fmtPct(night.memberPct), avg: fmtDuration(night.memberAvgMin) },
              { _key: 'v', group: t('Visitor'), vehicles: fmtNum(night.visitor), share: fmtPct(night.visitorPct), avg: fmtDuration(night.visitorAvgMin) },
            ]}
            footer={
              <>
                <td><strong>{t('Total')}</strong></td>
                <td className="num tnum"><strong>{fmtNum(night.total)}</strong></td>
                <td className="num tnum">100.0%</td>
                <td className="num tnum">{fmtDuration(night.avgDurationMin)}</td>
              </>
            }
          />
          <div className="note-row">
            <span>{t('Still inside now')}: <strong>{fmtNum(night.stillInside)}</strong></span>
            <span>{t('Overnight fees')}: <strong>{fmtBaht(night.fees)}</strong></span>
          </div>
        </Panel>

        <Panel title="Overnight Vehicles by Day" sub="Member vs visitor, per night">
          <AsyncState query={query} height={320} empty="No overnight parking in range.">
            {() => (nightDaily.length ? (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={nightDaily} margin={{ top: 6, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={(d) => fmtDate(`${d}T00:00:00`)} tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={{ stroke: 'var(--border-strong)' }} minTickGap={24} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--ink-muted)' }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-inset)' }}
                    content={<ChartTooltip labelFormatter={(d) => fmtDate(`${d}T00:00:00`, { day: '2-digit', month: 'short', year: 'numeric' })} valueFormatter={(v) => `${fmtNum(v)} cars`} />}
                  />
                  <Bar dataKey="member" name="Member" stackId="n" fill={C_NIGHT_MEMBER} maxBarSize={22} />
                  <Bar dataKey="visitor" name="Visitor" stackId="n" fill={C_NIGHT_VISITOR} radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="empty">{t('No overnight parking in range.')}</div>
            ))}
          </AsyncState>
        </Panel>
      </div>

      <Panel title="Time Period Statistics" sub="Per-hour in/out summary">
        <div className="prog-list" style={{ maxHeight: 340, overflowY: 'auto' }}>
          {periods.map((p) => (
            <ProgressRow
              key={p.hour}
              label={`${fmtHour(p.hour)} – ${String(p.hour).padStart(2, '0')}:59`}
              value={`${fmtNum(p.entries)} in / ${fmtNum(p.exits)} out`}
              pct={Math.min(100, p.exitRate)}
              color={p.net >= 0 ? 'var(--good)' : 'var(--danger)'}
              sub={<><span>Net: {p.net >= 0 ? '+' : ''}{fmtNum(p.net)}</span><span>Exit rate: {p.exitRate}%</span></>}
            />
          ))}
        </div>
      </Panel>

      <Panel
        title="Member / Visitor Plate Search"
        sub="Look up a member or visitor by license plate or card number"
        right={
          <div className="panel-filters">
            <label className="search-box">
              <IconSearch width={15} height={15} />
              <input
                className="input"
                placeholder={t('License plate or card no.')}
                value={plateQuery}
                onChange={(e) => setPlateQuery(e.target.value)}
              />
            </label>
            <select className="select" value={plateType} onChange={(e) => setPlateType(e.target.value)}>
              <option value="all">{t('Member + Visitor')}</option>
              <option value="member">{t('Member')}</option>
              <option value="visitor">{t('Visitor')}</option>
            </select>
          </div>
        }
      >
        {term ? (
          <>
            <div className="selection-bar">
              {search.loading ? t('Searching…') : `${fmtNum(search.data?.totalItems ?? 0)} ${t('matches')}`} · {t(rangeLabel(range))}
              <button className="btn tiny" onClick={() => setPlateQuery('')}>{t('Clear')}</button>
            </div>
            <AsyncState query={search} height={200} empty="No vehicle matches that plate in this range.">
              {() => (
                <DataTable
                  maxHeight={360}
                  empty="No vehicle matches that plate in this range."
                  rows={plateHits.map((r) => ({ ...r, _key: r.id }))}
                  columns={[
                    { key: 'plate', label: 'License Plate', render: (r) => <strong>{r.plate || '—'}</strong> },
                    { key: 'type', label: 'Type', render: (r) => <span className={`pill ${r.type}`}>{t(r.type)}</span> },
                    { key: 'cardNo', label: 'Card No.', render: (r) => r.cardNo || '—' },
                    { key: 'entryTime', label: 'Entry', render: (r) => fmtDateTime(r.entryTime) },
                    { key: 'exitTime', label: 'Exit', render: (r) => (r.exitTime ? fmtDateTime(r.exitTime) : '—') },
                    { key: 'durationMin', label: 'Duration', align: 'right', render: (r) => fmtDuration(r.durationMin) },
                    { key: 'overnight', label: 'Overnight', render: (r) => (r.overnight ? <span className="pill warn">{t('Overnight')}</span> : '—') },
                    { key: 'status', label: 'Status', render: (r) => <span className={`pill ${r.status === 'exited' ? 'ok' : 'inside'}`}>{t(r.status === 'exited' ? 'Exited' : 'Inside')}</span> },
                  ]}
                />
              )}
            </AsyncState>
          </>
        ) : (
          <div className="empty">{t('Type a license plate to search members and visitors.')}</div>
        )}
      </Panel>

      <Panel title="Recent Transactions" sub="Latest vehicle movements">
        <AsyncState query={query} height={240} empty="No transactions in this range.">
          {(d) => (
            <DataTable
              columns={[
                { key: 'entryTime', label: 'Entry', render: (r) => fmtTime(r.entryTime) },
                { key: 'exitTime', label: 'Exit', render: (r) => (r.exitTime ? fmtTime(r.exitTime) : '—') },
                { key: 'plate', label: 'License Plate', render: (r) => <strong>{r.plate || '—'}</strong> },
                { key: 'cardNo', label: 'Card No.', render: (r) => r.cardNo || '—' },
                { key: 'type', label: 'Type', render: (r) => <span className={`pill ${r.type}`}>{t(r.type)}</span> },
                { key: 'durationMin', label: 'Duration', align: 'right', render: (r) => fmtDuration(r.durationMin) },
                { key: 'status', label: 'Status', render: (r) => <span className={`pill ${r.status === 'exited' ? 'ok' : 'inside'}`}>{t(r.status === 'exited' ? 'Exited' : 'Inside')}</span> },
              ]}
              rows={(d.recent ?? []).map((r) => ({ ...r, _key: r.id }))}
              empty="No transactions in this range."
            />
          )}
        </AsyncState>
      </Panel>
    </>
  )
}

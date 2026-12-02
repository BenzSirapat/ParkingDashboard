/* =========================================================================
   Member request approval (อนุมัติคำขอเพิ่มสมาชิกจอดรถ).

     One approval step (since 2026-12-01): CRM (approvelevel 2) approves and
     USERINFO / User_vehicle / PkCard are written. From the Excel import only the
     "ขอเช่าเพิ่ม" (rent) rows wait for it; the rest is applied on import.
     PENDING_AUTHORITY is left only on requests escalated before that change —
     CRM finishes them on the same page.

   Request types: ADD, EXCHANGE (a new person takes over an existing member's
   right — the old member is retired) and DELETE (retire a member). Requests live
   in dbo.PkMemberRequest until the last approval. CRM picks the contract
   (Pkcar_contact) per vehicle type, the contract type, fee, billing and dates —
   the tenant only asks for CIR or TEMP, without price. Other accounts view only.

   Endpoints (ParkingDashboardAPI):
     GET  /member-requests?keyword=&status=
     GET  /member-requests/summary                    top-bar notification
     GET  /member-requests/{id}
     GET  /member-requests/{id}/contracts             the tenant's Pkcar_contact
     GET  /member-requests/{id}/vehicles/{vid}/image  registration copy
     GET  /member-requests/{id}/license-image         driving licence copy
     POST /member-requests/{id}/approve   { remark, grant }   grant at the CRM step
     POST /member-requests/{id}/reject    { remark }          remark required
     GET  /member-requests/approval-lock              accounting cut-off lock + locked now
     PUT  /member-requests/approval-lock              change it (administrators)

   Approval lock: during the accounting cut-off at the start of each month
   (default day 1 00:00 – day 3 23:59) nobody can approve; tenants keep
   submitting and the requests wait. A start date already in the past on the
   approval day moves to the approval date (the server does it and notes it in
   the history).

   The server decides which step an approve belongs to from the request status
   and the caller's approvelevel.
   ========================================================================= */

import { api, toQuery } from './api.js'

export const STATUS = {
  PENDING_BUILDING: 'PENDING_OPERATOR',
  PENDING_AUTHORITY: 'PENDING_AUTHORITY',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
}

export const STATUS_META = {
  [STATUS.PENDING_BUILDING]: { label: 'Awaiting CRM', pill: 'warn' },
  [STATUS.PENDING_AUTHORITY]: { label: 'Awaiting approval (old 2-step)', pill: 'visitor' },
  [STATUS.APPROVED]: { label: 'Approved', pill: 'ok' },
  [STATUS.REJECTED]: { label: 'Rejected', pill: 'danger' },
  [STATUS.CANCELLED]: { label: 'Cancelled by tenant', pill: '' },
}

export const STEP = { SUBMIT: 'SUBMIT', BUILDING: 'OPERATOR', AUTHORITY: 'AUTHORITY' }

export const STEP_LABEL = {
  [STEP.SUBMIT]: 'Tenant submitted',
  [STEP.BUILDING]: 'CRM',
  [STEP.AUTHORITY]: 'High authority',
}

export const TYPE = { ADD: 'ADD', EXCHANGE: 'EXCHANGE', DELETE: 'DELETE', UPDATE: 'UPDATE' }

export const TYPE_META = {
  [TYPE.ADD]: { label: 'Add member', pill: 'ok' },
  [TYPE.EXCHANGE]: { label: 'Exchange member', pill: 'visitor' },
  [TYPE.DELETE]: { label: 'Delete member', pill: 'danger' },
  [TYPE.UPDATE]: { label: 'Change member', pill: 'warn' },
}

/** USERINFO.Cardcontact_Cartype — the contract types of the desktop program. */
export const CONTACT_TYPES = [
  { value: 0, label: '0 - Temp' },
  { value: 1, label: '1 - Fix' },
  { value: 2, label: '2 - Cir' },
  { value: 3, label: '3 - Fix - Pay More' },
  { value: 4, label: '4 - Cir up Fix' },
]

export const contactTypeLabel = (v) => CONTACT_TYPES.find((c) => c.value === v)?.label ?? '—'

export const BILLING = [
  { value: 1, label: 'Company' },
  { value: 2, label: 'Employee' },
  { value: 3, label: 'Third party' },
]

/** CIR = free with the lease, TEMP = rented on top (paid). */
export const RIGHT_LABEL = {
  CIR: 'CIR — right with the lease',
  TEMP: 'TEMP — extra rental',
}

/**
 * The approval pages. `building` (CRM) is the one step; it also takes the
 * requests left at PENDING_AUTHORITY from the old two-step flow.
 */
export const STAGES = {
  building: {
    step: STEP.BUILDING,
    status: STATUS.PENDING_BUILDING,
    statuses: [STATUS.PENDING_BUILDING, STATUS.PENDING_AUTHORITY],
    title: 'CRM Approval',
    sub: 'CRM approves rent requests (ขอเช่าเพิ่ม) — applied on approve',
  },
  authority: {
    step: STEP.AUTHORITY,
    status: STATUS.PENDING_AUTHORITY,
    statuses: [STATUS.PENDING_AUTHORITY],
    title: 'High Authority Approval',
    sub: 'TEMP, Excel imports and requests outside the contract — applied on approve',
  },
}

export const fullName = (m) => [m?.firstNameTH, m?.lastNameTH].filter(Boolean).join(' ') || '—'

export const vehiclesOf = (req) => [...(req.member?.cars || []), ...(req.member?.motorcycles || [])]

export const plates = (req) => vehiclesOf(req).map((v) => v.licensePlate).filter(Boolean)

/** The contracts granted at the building step, as one line. */
export const grantedRight = (req) =>
  [req.grant?.carContactName, req.grant?.motorContactName].filter(Boolean).join(' / ')

/** Who did this step last (approvals are append-only). */
export const stepRecord = (req, step) =>
  [...(req?.approvals || [])].reverse().find((a) => a.step === step && a.action !== 'SUBMIT' && a.action !== 'CANCEL') ?? null

/* ---------------------------------------------------------------- endpoints */

export const memberApprovalApi = {
  list: (params, signal) => api.get(`/member-requests${toQuery(params)}`, { signal }),
  summary: (signal) => api.get('/member-requests/summary', { signal }),
  get: (id, signal) => api.get(`/member-requests/${id}`, { signal }),
  contracts: (id, signal) => api.get(`/member-requests/${id}/contracts`, { signal }),
  vehicleImage: (id, vehicleId, signal) => api.get(`/member-requests/${id}/vehicles/${vehicleId}/image`, { signal }),
  licenseImage: (id, signal) => api.get(`/member-requests/${id}/license-image`, { signal }),
  approve: (id, { remark, grant }) => api.post(`/member-requests/${id}/approve`, { remark, grant }),
  reject: (id, { remark }) => api.post(`/member-requests/${id}/reject`, { remark }),
  approvalLock: (signal) => api.get('/member-requests/approval-lock', { signal }),
  saveApprovalLock: (body) => api.put('/member-requests/approval-lock', body),
}

/** yyyy-mm-dd of the server clock the lock endpoint returns (falls back to the browser). */
export const serverToday = (lock) => {
  const v = lock?.serverNow
  if (v) return String(v).slice(0, 10)
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Fired after an approve / reject so the top-bar bell refreshes straight away
 * instead of waiting for its next poll.
 */
export const MEMBER_REQUESTS_CHANGED = 'member-requests-changed'
export const notifyMemberRequestsChanged = () => window.dispatchEvent(new Event(MEMBER_REQUESTS_CHANGED))

/**
 * GPS 精度复测路线领域逻辑。
 *
 * 核心约束：
 * 1. 只有设备回传且带精度的定位记录才能作为“实测精度”；手工坐标一律按缺精度处理。
 * 2. 筛选同时支持“缺精度”和“精度差”。
 * 3. 路线以 (地块, 点位/locationKey) 为隔离键，同名“北口”在不同地块不能合并。
 * 4. 同一设备定位记录重复上报 / 重复起单必须幂等，不能产生两份有效路线。
 * 5. 达标读数可以抵销待测；迟到读数与已开始复测冲突时，可办结或转接手人核认的补充证据。
 * 6. 所有采用、核认、办结动作都留接手记录；完成后仍可追溯全部来源和实际采用笔。
 */

export const GPS_RETEST_STORAGE_KEY = 'field-patrol:gps-retest:v1'

/** 米：<= 该值视为达标，8 米读数可抵销；80 米为精度差。 */
export const ACCURACY_LIMIT_METERS = 10

export const DEMO_ROUTE_ID = 'RT-GPS-20261203-BK01'
export const DEMO_TASK_ID = 'TASK-GPS-20261203-BK01'
export const DEMO_STOP_ID = 'STOP-GPS-20261203-BK01-1'
export const NORTH_B01_POINT_ID = 'PNT-B01-BEIKOU-80'
export const NORTH_A01_POINT_ID = 'PNT-A01-BEIKOU-MANUAL'
export const POOR_80_READING_ID = 'RD-B01-BEIKOU-80'
export const LATE_8_READING_ID = 'RD-B01-BEIKOU-8'

export type AccuracyFilter = '' | 'missing' | 'poor' | 'qualified'
export type AccuracyClass = 'missing' | 'poor' | 'qualified'
export type CoordinateSource = 'device-gps' | 'manual'
export type ReadingDeliveryStatus = 'received' | 'pending-arrival'
export type ReadingUsage =
  | 'poor-basis'
  | 'manual-record'
  | 'original-measurement'
  | 'qualified-offset'
  | 'supplementary-evidence'
  | 'field-retest'

export type ReadingAdoptionState = 'available' | 'evidence-accepted' | 'adopted'
export type RouteStatus = 'draft' | 'dispatched' | 'in_progress' | 'completed' | 'cancelled'
export type TaskStatus = 'pending' | 'claimed' | 'in_progress' | 'completed' | 'cancelled'
export type StopStatus = 'pending' | 'arrived' | 'started' | 'completed'

export interface RetestPoint {
  id: string
  markerCode: string
  plotId: string
  plotName: string
  siteName: string
  /** 同一物理点位的稳定身份；不同地块的同名点位必须使用不同 key。 */
  locationKey: string
  name: string
  longitude: number
  latitude: number
  coordinateSource: CoordinateSource
  /** 仅当 coordinateSource=device-gps 且设备给出数值时才有权威精度。 */
  accuracyMeters: number | null
  accuracyReadingId: string | null
  owner: string
  note?: string
}

export interface LocationReading {
  id: string
  pointId: string
  locationKey: string
  plotId: string
  plotName: string
  siteName: string
  longitude: number
  latitude: number
  accuracyMeters: number | null
  coordinateSource: CoordinateSource
  deviceId: string
  /** 设备侧定位记录唯一号；重复发送同一记录靠它幂等。 */
  deviceRecordId: string
  capturedAt: string
  receivedAt: string | null
  deliveryStatus: ReadingDeliveryStatus
  usage: ReadingUsage
  adoptionState: ReadingAdoptionState
  adoptedRouteId?: string | null
  adoptedStopId?: string | null
  note?: string
}

export interface RouteStop {
  id: string
  routeId: string
  pointId: string
  sequence: number
  status: StopStatus
  checkInAt: string | null
  startedAt: string | null
  completedAt: string | null
  adoptedReadingId: string | null
  supplementReadingIds: string[]
  note?: string
}

export interface RouteResolution {
  kind: 'qualified-offset-close' | 'field-retest-close' | 'supplement-continue' | 'cancelled'
  readingId?: string
  handoverId?: string
  decidedBy: string
  decidedAt: string
  summary: string
}

export interface RetestRoute {
  id: string
  code: string
  name: string
  agronomist: string
  status: RouteStatus
  stopIds: string[]
  sourceDeviceRecordIds: string[]
  idempotencyKey?: string | null
  taskId?: string | null
  evidenceReadingIds: string[]
  createdAt: string
  dispatchedAt: string | null
  startedAt: string | null
  completedAt: string | null
  resolution: RouteResolution | null
  note?: string
}

export interface RetestTask {
  id: string
  code: string
  routeId: string
  title: string
  assignee: string
  dispatcher: string
  status: TaskStatus
  createdAt: string
  claimedAt: string | null
  startedAt: string | null
  completedAt: string | null
  note?: string
}

export type HandoverKind = 'route-adoption' | 'supplement-acknowledgement'
export type HandoverDecision = 'offset-and-close' | 'supplement-only' | 'field-retest-adoption'

export interface HandoverRecord {
  id: string
  routeId: string
  stopId: string
  readingId: string
  kind: HandoverKind
  decision: HandoverDecision
  acceptedBy: string
  acceptedAt: string
  deviceId?: string
  note: string
}

export interface WorkflowEvent {
  id: string
  at: string
  type: string
  message: string
  routeId?: string
  stopId?: string
  readingId?: string
  taskId?: string
}

export interface GpsRetestState {
  version: 1
  points: RetestPoint[]
  readings: LocationReading[]
  routes: RetestRoute[]
  stops: RouteStop[]
  tasks: RetestTask[]
  handovers: HandoverRecord[]
  events: WorkflowEvent[]
  counters: Record<string, number>
}

export interface ActionResult<TData = unknown> {
  ok: boolean
  message: string
  duplicated?: boolean
  data?: TData
}

export interface RouteActionData {
  route: RetestRoute
  stops: RouteStop[]
  duplicated: boolean
  warnings: string[]
}

export interface StartStopData {
  route: RetestRoute
  stop: RouteStop
  task: RetestTask | null
  deliveredReadings: LocationReading[]
  evaluation: StopEvaluation
}

export interface StopEvaluation {
  route: RetestRoute
  stop: RouteStop
  point: RetestPoint
  sameLocationReadings: LocationReading[]
  qualifiedReadings: LocationReading[]
  lateReadings: LocationReading[]
  conflictWithStartedRetest: boolean
  canOffset: boolean
  requiresHandoverConfirmation: boolean
  blockers: string[]
  warnings: string[]
  recommended: 'offset-close' | 'supplement-confirmation' | 'collect-new-reading'
}

export interface RouteTrace {
  route: RetestRoute
  task: RetestTask | null
  stops: Array<{ stop: RouteStop; point: RetestPoint }>
  readings: LocationReading[]
  handovers: HandoverRecord[]
  events: WorkflowEvent[]
  adoptedReading: LocationReading | null
  supplementReadings: LocationReading[]
}

/* ------------------------------------------------------------------ */
/* 基础工具                                                             */
/* ------------------------------------------------------------------ */

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function toIso(value: string | number | Date = new Date()): string {
  if (typeof value === 'string') return value
  if (value instanceof Date) return value.toISOString()
  return new Date(value).toISOString()
}

export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s,，。、;；:：/\\|-]+/g, '')
    .trim()
}

export function normalizeSiteName(value: string): string {
  return normalizeSearch(value)
}

function nextId(state: GpsRetestState, prefix: string, counterKey: string): string {
  state.counters[counterKey] = (state.counters[counterKey] ?? 0) + 1
  return `${prefix}-${String(state.counters[counterKey]).padStart(3, '0')}`
}

function addEvent(
  state: GpsRetestState,
  event: Omit<WorkflowEvent, 'id'>,
): WorkflowEvent {
  const record: WorkflowEvent = { id: nextId(state, 'EVT', 'event'), ...event }
  state.events.push(record)
  return record
}

function fail<TData = never>(message: string): ActionResult<TData> {
  return { ok: false, message }
}

function succeed<T>(message: string, data?: T, duplicated = false): ActionResult<T> {
  return { ok: true, message, duplicated, data }
}

function traceSucceed(
  state: GpsRetestState,
  routeId: string,
  message: string,
  duplicated = false,
): ActionResult<RouteTrace> {
  const trace = getRouteTrace(state, routeId)
  if (!trace) return fail<RouteTrace>('没有找到路线追溯数据')
  return succeed(message, trace, duplicated)
}

export function isQualifiedAccuracy(accuracyMeters: number | null | undefined): boolean {
  return (
    typeof accuracyMeters === 'number' &&
    Number.isFinite(accuracyMeters) &&
    accuracyMeters >= 0 &&
    accuracyMeters <= ACCURACY_LIMIT_METERS
  )
}

/** 手填坐标即使带一个口头精度数字，也不能成为设备实测精度。 */
export function accuracyClass(
  pointOrReading: Pick<RetestPoint, 'coordinateSource' | 'accuracyMeters'>,
): AccuracyClass {
  if (pointOrReading.coordinateSource !== 'device-gps') return 'missing'
  if (
    pointOrReading.accuracyMeters === null ||
    !Number.isFinite(pointOrReading.accuracyMeters) ||
    pointOrReading.accuracyMeters < 0
  ) {
    return 'missing'
  }
  return pointOrReading.accuracyMeters <= ACCURACY_LIMIT_METERS ? 'qualified' : 'poor'
}

export function canUseReadingForOffset(reading: LocationReading | undefined | null): boolean {
  if (!reading) return false
  return (
    reading.coordinateSource === 'device-gps' &&
    reading.deliveryStatus === 'received' &&
    isQualifiedAccuracy(reading.accuracyMeters)
  )
}

export function routeGroupKey(point: Pick<RetestPoint, 'plotId' | 'siteName' | 'locationKey'>): string {
  return point.locationKey || `${point.plotId}::${normalizeSiteName(point.siteName)}`
}

/* ------------------------------------------------------------------ */
/* 种子数据：北口 80 米 / 迟到 8 米 / 同名不同地块                        */
/* ------------------------------------------------------------------ */

const SEED_POINTS: RetestPoint[] = [
  {
    id: NORTH_B01_POINT_ID,
    markerCode: 'MARK-GPS-B01-BEIKOU',
    plotId: 'PLOT-B01',
    plotName: 'B01北区连片地块',
    siteName: '北口',
    locationKey: 'LOC-PLOT-B01-BEIKOU-GATE',
    name: 'B01地块北口误差标点（实测80米）',
    longitude: 120.1588,
    latitude: 30.2912,
    coordinateSource: 'device-gps',
    accuracyMeters: 80,
    accuracyReadingId: POOR_80_READING_ID,
    owner: '李四',
    note: '手机筛选“北口 + 精度差”应唯一定位到该点。',
  },
  {
    id: NORTH_A01_POINT_ID,
    markerCode: 'MARK-GPS-A01-BEIKOU-MANUAL',
    plotId: 'PLOT-A01',
    plotName: 'A01水稻地块',
    siteName: '北口',
    locationKey: 'LOC-PLOT-A01-BEIKOU-EDGE',
    name: 'A01地块北口手填坐标（缺实测精度）',
    longitude: 120.1518,
    latitude: 30.2862,
    coordinateSource: 'manual',
    accuracyMeters: null,
    accuracyReadingId: 'RD-A01-BEIKOU-MANUAL',
    owner: '张三',
    note: '与 B01 北口同名，但属于不同地块，路线不得合并。',
  },
  {
    id: 'PNT-B01-SOUTH-NOACC',
    markerCode: 'MARK-GPS-B01-NANKOU',
    plotId: 'PLOT-B01',
    plotName: 'B01北区连片地块',
    siteName: '南口',
    locationKey: 'LOC-PLOT-B01-NANKOU-GATE',
    name: 'B01地块南口设备记录（精度缺失）',
    longitude: 120.1602,
    latitude: 30.2768,
    coordinateSource: 'device-gps',
    accuracyMeters: null,
    accuracyReadingId: 'RD-B01-SOUTH-NOACC',
    owner: '李四',
    note: '旧版手机未回传 accuracy。',
  },
  {
    id: 'PNT-B02-EAST-POOR',
    markerCode: 'MARK-GPS-B02-DONGKOU',
    plotId: 'PLOT-B02',
    plotName: 'B02东区开阔地块',
    siteName: '东口',
    locationKey: 'LOC-PLOT-B02-DONGKOU-GATE',
    name: 'B02地块东口误差标点（实测42米）',
    longitude: 120.1662,
    latitude: 30.2784,
    coordinateSource: 'device-gps',
    accuracyMeters: 42,
    accuracyReadingId: 'RD-B02-EAST-42',
    owner: '王五',
    note: '另一个精度差候选，可加入同一条田间路线。',
  },
  {
    id: 'PNT-A01-CENTER-GOOD',
    markerCode: 'MARK-GPS-A01-CENTER',
    plotId: 'PLOT-A01',
    plotName: 'A01水稻地块',
    siteName: '地块中心',
    locationKey: 'LOC-PLOT-A01-CENTER',
    name: 'A01地块中心达标标点（实测6米）',
    longitude: 120.1523,
    latitude: 30.2841,
    coordinateSource: 'device-gps',
    accuracyMeters: 6,
    accuracyReadingId: 'RD-A01-CENTER-6',
    owner: '张三',
    note: '精度达标，不应进入精度差起单列表。',
  },
]

const SEED_READINGS: LocationReading[] = [
  {
    id: POOR_80_READING_ID,
    pointId: NORTH_B01_POINT_ID,
    locationKey: 'LOC-PLOT-B01-BEIKOU-GATE',
    plotId: 'PLOT-B01',
    plotName: 'B01北区连片地块',
    siteName: '北口',
    longitude: 120.1588,
    latitude: 30.2912,
    accuracyMeters: 80,
    coordinateSource: 'device-gps',
    deviceId: 'PHONE-FIELD-07',
    deviceRecordId: 'DEV-GPS-20260928-B01-BEIKOU-80',
    capturedAt: '2026-09-28T09:12:31+08:00',
    receivedAt: '2026-09-28T09:13:02+08:00',
    deliveryStatus: 'received',
    usage: 'poor-basis',
    adoptionState: 'available',
    note: '北口首测，GPS 漂移，设备报告误差半径 80 米。',
  },
  {
    id: LATE_8_READING_ID,
    pointId: NORTH_B01_POINT_ID,
    locationKey: 'LOC-PLOT-B01-BEIKOU-GATE',
    plotId: 'PLOT-B01',
    plotName: 'B01北区连片地块',
    siteName: '北口',
    longitude: 120.1592,
    latitude: 30.2919,
    accuracyMeters: 8,
    coordinateSource: 'device-gps',
    deviceId: 'PHONE-FIELD-07',
    deviceRecordId: 'DEV-GPS-20261203-B01-BEIKOU-08',
    capturedAt: '2026-12-03T08:17:22+08:00',
    receivedAt: null,
    deliveryStatus: 'pending-arrival',
    usage: 'original-measurement',
    adoptionState: 'available',
    note: '同一手机晨间先前采集的 8 米读数；在点击开始复测时才迟到回传。',
  },
  {
    id: 'RD-A01-BEIKOU-MANUAL',
    pointId: NORTH_A01_POINT_ID,
    locationKey: 'LOC-PLOT-A01-BEIKOU-EDGE',
    plotId: 'PLOT-A01',
    plotName: 'A01水稻地块',
    siteName: '北口',
    longitude: 120.1518,
    latitude: 30.2862,
    accuracyMeters: null,
    coordinateSource: 'manual',
    deviceId: 'WORKSTATION-WEB',
    deviceRecordId: 'MANUAL-MARK-A01-BEIKOU-20261201',
    capturedAt: '2026-12-01T16:20:00+08:00',
    receivedAt: '2026-12-01T16:20:00+08:00',
    deliveryStatus: 'received',
    usage: 'manual-record',
    adoptionState: 'available',
    note: '工作站手工录入坐标，没有设备精度。',
  },
  {
    id: 'RD-B01-SOUTH-NOACC',
    pointId: 'PNT-B01-SOUTH-NOACC',
    locationKey: 'LOC-PLOT-B01-NANKOU-GATE',
    plotId: 'PLOT-B01',
    plotName: 'B01北区连片地块',
    siteName: '南口',
    longitude: 120.1602,
    latitude: 30.2768,
    accuracyMeters: null,
    coordinateSource: 'device-gps',
    deviceId: 'PHONE-FIELD-03',
    deviceRecordId: 'DEV-GPS-20261120-B01-SOUTH-NOACC',
    capturedAt: '2026-11-20T14:05:10+08:00',
    receivedAt: '2026-11-20T14:06:00+08:00',
    deliveryStatus: 'received',
    usage: 'original-measurement',
    adoptionState: 'available',
    note: '定位成功但旧客户端未上报 accuracy。',
  },
  {
    id: 'RD-B02-EAST-42',
    pointId: 'PNT-B02-EAST-POOR',
    locationKey: 'LOC-PLOT-B02-DONGKOU-GATE',
    plotId: 'PLOT-B02',
    plotName: 'B02东区开阔地块',
    siteName: '东口',
    longitude: 120.1662,
    latitude: 30.2784,
    accuracyMeters: 42,
    coordinateSource: 'device-gps',
    deviceId: 'PHONE-FIELD-05',
    deviceRecordId: 'DEV-GPS-20261125-B02-EAST-42',
    capturedAt: '2026-11-25T10:42:00+08:00',
    receivedAt: '2026-11-25T10:42:20+08:00',
    deliveryStatus: 'received',
    usage: 'poor-basis',
    adoptionState: 'available',
    note: '东区开阔处仍有 42 米误差。',
  },
  {
    id: 'RD-A01-CENTER-6',
    pointId: 'PNT-A01-CENTER-GOOD',
    locationKey: 'LOC-PLOT-A01-CENTER',
    plotId: 'PLOT-A01',
    plotName: 'A01水稻地块',
    siteName: '地块中心',
    longitude: 120.1523,
    latitude: 30.2841,
    accuracyMeters: 6,
    coordinateSource: 'device-gps',
    deviceId: 'PHONE-FIELD-02',
    deviceRecordId: 'DEV-GPS-20261118-A01-CENTER-6',
    capturedAt: '2026-11-18T11:00:00+08:00',
    receivedAt: '2026-11-18T11:00:12+08:00',
    deliveryStatus: 'received',
    usage: 'original-measurement',
    adoptionState: 'available',
    note: '精度 6 米，可作为达标读数。',
  },
]

function baseState(): GpsRetestState {
  return {
    version: 1,
    points: clone(SEED_POINTS),
    readings: clone(SEED_READINGS),
    routes: [],
    stops: [],
    tasks: [],
    handovers: [],
    events: [],
    counters: { route: 0, task: 0, stop: 0, handover: 0, event: 0, reading: 0 },
  }
}

/** 只有标点和实测来源，没有任何路线；用于演示“按精度起单”。 */
export function createCandidateState(): GpsRetestState {
  const state = baseState()
  addEvent(state, {
    at: '2026-12-03T08:30:00+08:00',
    type: 'seed-loaded',
    message: '已载入 GPS 标点与设备实测记录，可按缺精度/精度差筛选并起单。',
  })
  return state
}

/** 默认剧本：路线已派发，陈岭已到 B01 北口但尚未开始；8 米读数仍迟到。 */
export function createDemoState(): GpsRetestState {
  const state = createCandidateState()
  const now = '2026-12-03T09:20:00+08:00'

  const route: RetestRoute = {
    id: DEMO_ROUTE_ID,
    code: DEMO_ROUTE_ID,
    name: 'B01北口定位复测路线',
    agronomist: '林禾',
    status: 'dispatched',
    stopIds: [DEMO_STOP_ID],
    sourceDeviceRecordIds: ['DEV-GPS-20260928-B01-BEIKOU-80'],
    idempotencyKey: 'DEMO-B01-BEIKOU-ROUTE',
    taskId: DEMO_TASK_ID,
    evidenceReadingIds: [],
    createdAt: '2026-12-03T08:40:00+08:00',
    dispatchedAt: '2026-12-03T08:42:00+08:00',
    startedAt: null,
    completedAt: null,
    resolution: null,
    note: '农技员按 80 米精度差起单，选择 B01 北口路线后派发。',
  }

  const stop: RouteStop = {
    id: DEMO_STOP_ID,
    routeId: DEMO_ROUTE_ID,
    pointId: NORTH_B01_POINT_ID,
    sequence: 1,
    status: 'arrived',
    checkInAt: '2026-12-03T09:18:00+08:00',
    startedAt: null,
    completedAt: null,
    adoptedReadingId: null,
    supplementReadingIds: [],
    note: '陈岭已走到 B01 北口，尚未点击开始测量。',
  }

  const task: RetestTask = {
    id: DEMO_TASK_ID,
    code: DEMO_TASK_ID,
    routeId: DEMO_ROUTE_ID,
    title: 'B01地块北口80米标点现场补测',
    assignee: '陈岭',
    dispatcher: '王敏',
    status: 'claimed',
    createdAt: '2026-12-03T08:42:00+08:00',
    claimedAt: '2026-12-03T08:55:00+08:00',
    startedAt: null,
    completedAt: null,
    note: '同一手机 PHONE-FIELD-07 存有一条尚未回传的 8 米记录。',
  }

  state.routes.push(route)
  state.stops.push(stop)
  state.tasks.push(task)

  addEvent(state, {
    at: route.createdAt,
    type: 'route-created',
    routeId: route.id,
    stopId: stop.id,
    message: `农技员林禾按精度差选择 ${route.name}，路线包含 1 个按地块隔离的点位。`,
  })
  addEvent(state, {
    at: route.dispatchedAt ?? now,
    type: 'route-dispatched',
    routeId: route.id,
    taskId: task.id,
    message: `调度王敏将路线派发为任务 ${task.code}，现场领用人：${task.assignee}。`,
  })
  addEvent(state, {
    at: task.claimedAt ?? now,
    type: 'task-claimed',
    routeId: route.id,
    taskId: task.id,
    message: `${task.assignee}已领用任务并前往 B01 北口。`,
  })
  addEvent(state, {
    at: stop.checkInAt ?? now,
    type: 'stop-check-in',
    routeId: route.id,
    stopId: stop.id,
    taskId: task.id,
    message: `${task.assignee}已到达北口，等待发出开始复测请求。`,
  })

  return state
}

/* ------------------------------------------------------------------ */
/* 查询与路线规划                                                        */
/* ------------------------------------------------------------------ */

export function searchRetestPoints(
  state: GpsRetestState,
  query = '',
  filter: AccuracyFilter = '',
): RetestPoint[] {
  const keyword = normalizeSearch(query)
  return state.points.filter((point) => {
    const haystack = normalizeSearch(
      [
        point.id,
        point.markerCode,
        point.plotId,
        point.plotName,
        point.siteName,
        point.name,
        point.locationKey,
        point.owner,
        String(point.longitude),
        String(point.latitude),
        point.accuracyMeters === null ? '' : String(point.accuracyMeters),
      ].join(' '),
    )
    if (keyword && !haystack.includes(keyword)) return false
    const cls = accuracyClass(point)
    if (filter === 'missing' && cls !== 'missing') return false
    if (filter === 'poor' && cls !== 'poor') return false
    if (filter === 'qualified' && cls !== 'qualified') return false
    return true
  })
}

export interface RoutePlanItem {
  point: RetestPoint
  key: string
  sameNameInOtherPlots: RetestPoint[]
}

export function planRouteStops(state: GpsRetestState, pointIds: string[]): RoutePlanItem[] {
  return [...new Set(pointIds.map(String))].map((pointId) => {
    const point = state.points.find((item) => item.id === pointId)
    if (!point) throw new Error(`没有找到待复测标点：${pointId}`)
    const sameNameInOtherPlots = state.points.filter(
      (item) =>
        normalizeSiteName(item.siteName) === normalizeSiteName(point.siteName) &&
        item.plotId !== point.plotId,
    )
    return { point, key: routeGroupKey(point), sameNameInOtherPlots }
  })
}

export function findDuplicateDeviceReading(
  state: GpsRetestState,
  deviceRecordId: string,
): LocationReading | undefined {
  const key = deviceRecordId.trim()
  return state.readings.find((reading) => reading.deviceRecordId === key)
}

/* ------------------------------------------------------------------ */
/* 设备读数入库（幂等）                                                  */
/* ------------------------------------------------------------------ */

export interface IngestReadingInput {
  id?: string
  pointId: string
  longitude: number
  latitude: number
  accuracyMeters?: number | null
  coordinateSource?: CoordinateSource
  deviceId: string
  deviceRecordId: string
  capturedAt?: string
  receivedAt?: string
  deliveryStatus?: ReadingDeliveryStatus
  usage?: ReadingUsage
  note?: string
  now?: string
}

export function ingestDeviceReading(
  state: GpsRetestState,
  input: IngestReadingInput,
): ActionResult<{ reading: LocationReading; duplicated: boolean }> {
  const deviceRecordId = input.deviceRecordId.trim()
  if (!deviceRecordId) return fail('设备定位记录号不能为空')
  const existing = findDuplicateDeviceReading(state, deviceRecordId)
  if (existing) {
    return succeed('同一设备定位记录已接收，重复发送未重复入库', { reading: existing, duplicated: true }, true)
  }

  const point = state.points.find((item) => item.id === input.pointId)
  if (!point) return fail(`没有找到关联标点：${input.pointId}`)
  if (!Number.isFinite(input.longitude) || !Number.isFinite(input.latitude)) {
    return fail('定位坐标必须是数字')
  }

  const coordinateSource: CoordinateSource = input.coordinateSource ?? 'device-gps'
  const accuracyMeters =
    coordinateSource === 'device-gps' && typeof input.accuracyMeters === 'number'
      ? input.accuracyMeters
      : null
  const now = toIso(input.now)
  const reading: LocationReading = {
    id: input.id ?? nextId(state, 'RD', 'reading'),
    pointId: point.id,
    locationKey: point.locationKey,
    plotId: point.plotId,
    plotName: point.plotName,
    siteName: point.siteName,
    longitude: input.longitude,
    latitude: input.latitude,
    accuracyMeters,
    coordinateSource,
    deviceId: input.deviceId,
    deviceRecordId,
    capturedAt: toIso(input.capturedAt ?? now),
    receivedAt: input.deliveryStatus === 'pending-arrival' ? null : toIso(input.receivedAt ?? now),
    deliveryStatus: input.deliveryStatus ?? 'received',
    usage: input.usage ?? 'original-measurement',
    adoptionState: 'available',
    adoptedRouteId: null,
    adoptedStopId: null,
    note: input.note,
  }
  state.readings.push(reading)
  addEvent(state, {
    at: reading.receivedAt ?? now,
    type: 'reading-received',
    readingId: reading.id,
    message: `接收${coordinateSource === 'device-gps' ? '设备实测' : '手工'}记录 ${deviceRecordId}${
      accuracyMeters === null ? '（无实测精度）' : `，精度 ±${accuracyMeters} 米`
    }`,
  })
  return succeed('设备定位记录已入库', { reading, duplicated: false })
}

/* ------------------------------------------------------------------ */
/* 起单、派发、领用、签到、开始                                           */
/* ------------------------------------------------------------------ */

export interface CreateRouteInput {
  pointIds: string[]
  name?: string
  agronomist?: string
  idempotencyKey?: string
  now?: string
}

export function createRoute(
  state: GpsRetestState,
  input: CreateRouteInput,
): ActionResult<RouteActionData> {
  const now = toIso(input.now)
  const pointIds = [...new Set((input.pointIds ?? []).map(String))]
  if (!pointIds.length) return fail('请至少选择一个需要复测的标点')

  let plan: RoutePlanItem[]
  try {
    plan = planRouteStops(state, pointIds)
  } catch (error) {
    return fail(error instanceof Error ? error.message : '复测路线规划失败')
  }

  const explicitKey = input.idempotencyKey?.trim()
  if (explicitKey) {
    const existingByKey = state.routes.find(
      (route) => route.idempotencyKey === explicitKey && route.status !== 'cancelled',
    )
    if (existingByKey) {
      return duplicateRouteResult(state, existingByKey, '相同起单请求已生成路线，未重复派单')
    }
  }

  // 同一标点已有未完结路线时，不允许再开一份有效路线。
  const activeStopForPoint = state.stops.find((stop) => {
    if (!pointIds.includes(stop.pointId)) return false
    const route = state.routes.find((item) => item.id === stop.routeId)
    return route && route.status !== 'cancelled' && stop.status !== 'completed'
  })
  if (activeStopForPoint) {
    const route = state.routes.find((item) => item.id === activeStopForPoint.routeId)
    if (route) return duplicateRouteResult(state, route, '所选标点已在有效复测路线中，未重复起单')
  }

  // 同一设备定位记录已经进入未取消路线时，重复发送不得再派一份有效路线。
  // 收集该点位/物理位置上的全部来源记录，包括迟到但已入库的读数。
  const sourceRecordIds = [
    ...new Set(
      plan.flatMap((item) =>
        state.readings
          .filter(
            (reading) =>
              reading.pointId === item.point.id || reading.locationKey === item.point.locationKey,
          )
          .map((reading) => reading.deviceRecordId),
      ),
    ),
  ]
  const routeByDeviceRecord = state.routes.find(
    (route) =>
      route.status !== 'cancelled' &&
      sourceRecordIds.some((recordId) => route.sourceDeviceRecordIds.includes(recordId)),
  )
  if (routeByDeviceRecord) {
    return duplicateRouteResult(
      state,
      routeByDeviceRecord,
      '同一设备定位记录已派出有效路线，重复发送被幂等拦截',
    )
  }

  const warnings: string[] = []
  for (const item of plan) {
    if (item.sameNameInOtherPlots.length) {
      const plots = [...new Set(item.sameNameInOtherPlots.map((point) => `${point.plotId} ${point.plotName}`))]
      warnings.push(
        `同名点位“${item.point.siteName}”在其他地块也存在：${plots.join('、')}；已按 ${item.point.plotId} 独立成站，未合并。`,
      )
    }
  }

  const routeId = nextId(state, 'RT', 'route')
  const routeName =
    input.name?.trim() ||
    `${plan.map((item) => `${item.point.plotId}·${item.point.siteName}`).join(' / ')}定位复测路线`

  const route: RetestRoute = {
    id: routeId,
    code: routeId,
    name: routeName,
    agronomist: input.agronomist?.trim() || '林禾',
    status: 'draft',
    stopIds: [],
    sourceDeviceRecordIds: sourceRecordIds,
    idempotencyKey: explicitKey ?? null,
    taskId: null,
    evidenceReadingIds: [],
    createdAt: now,
    dispatchedAt: null,
    startedAt: null,
    completedAt: null,
    resolution: null,
  }

  const stops: RouteStop[] = plan.map((item, index) => ({
    id: nextId(state, 'STOP', 'stop'),
    routeId: route.id,
    pointId: item.point.id,
    sequence: index + 1,
    status: 'pending',
    checkInAt: null,
    startedAt: null,
    completedAt: null,
    adoptedReadingId: null,
    supplementReadingIds: [],
  }))
  route.stopIds = stops.map((stop) => stop.id)

  state.routes.push(route)
  state.stops.push(...stops)
  addEvent(state, {
    at: now,
    type: 'route-created',
    routeId: route.id,
    message: `农技员${route.agronomist}按精度起单，生成路线 ${route.code}，共 ${stops.length} 个地块隔离点位。${
      warnings.length ? ` 提醒：${warnings.join('；')}` : ''
    }`,
  })

  return succeed(
    `已生成复测路线 ${route.code}：${route.name}`,
    { route, stops, duplicated: false, warnings } satisfies RouteActionData,
  )
}

function duplicateRouteResult(
  state: GpsRetestState,
  route: RetestRoute,
  message: string,
): ActionResult<RouteActionData> {
  const stops = state.stops.filter((stop) => stop.routeId === route.id).sort((a, b) => a.sequence - b.sequence)
  return succeed(message, { route, stops, duplicated: true, warnings: [] } satisfies RouteActionData, true)
}

export interface DispatchRouteInput {
  routeId: string
  assignee: string
  dispatcher?: string
  now?: string
}

export function dispatchRoute(
  state: GpsRetestState,
  input: DispatchRouteInput,
): ActionResult<{ route: RetestRoute; task: RetestTask }> {
  const now = toIso(input.now)
  const route = state.routes.find((item) => item.id === input.routeId)
  if (!route) return fail('没有找到复测路线')
  if (route.status !== 'draft') return fail(`路线当前状态为「${route.status}」，不能重复派发`)
  const assignee = input.assignee.trim()
  if (!assignee) return fail('请填写现场领用人')

  const taskId = nextId(state, 'TASK', 'task')
  const task: RetestTask = {
    id: taskId,
    code: taskId,
    routeId: route.id,
    title: `${route.name}现场补测`,
    assignee,
    dispatcher: input.dispatcher?.trim() || '王敏',
    status: 'pending',
    createdAt: now,
    claimedAt: null,
    startedAt: null,
    completedAt: null,
  }
  route.status = 'dispatched'
  route.taskId = task.id
  route.dispatchedAt = now
  state.tasks.push(task)
  addEvent(state, {
    at: now,
    type: 'route-dispatched',
    routeId: route.id,
    taskId: task.id,
    message: `任务 ${task.code} 已由${task.dispatcher}派发给现场领用人 ${assignee}。`,
  })
  return succeed(`路线已派发为任务 ${task.code}`, { route, task })
}

export function claimTask(
  state: GpsRetestState,
  taskId: string,
  actor = '陈岭',
  now?: string,
): ActionResult<{ task: RetestTask }> {
  const task = state.tasks.find((item) => item.id === taskId)
  if (!task) return fail('没有找到复测任务')
  if (task.status !== 'pending') return fail(`任务已处于「${task.status}」状态`)
  const at = toIso(now)
  task.status = 'claimed'
  task.claimedAt = at
  if (actor) task.assignee = actor
  addEvent(state, {
    at,
    type: 'task-claimed',
    routeId: task.routeId,
    taskId: task.id,
    message: `${task.assignee}已领用定位复测任务。`,
  })
  return succeed('任务领用成功', { task })
}

export function checkInStop(
  state: GpsRetestState,
  routeId: string,
  stopId: string,
  actor = '陈岭',
  now?: string,
): ActionResult<{ stop: RouteStop }> {
  const context = findStopContext(state, routeId, stopId)
  if (!context) return fail('没有找到路线站点')
  const { stop, task } = context
  if (stop.status === 'completed') return fail('该站点已办结')
  const at = toIso(now)
  stop.status = 'arrived'
  stop.checkInAt = stop.checkInAt ?? at
  if (task && task.status === 'pending') {
    task.status = 'claimed'
    task.claimedAt = at
    task.assignee = actor || task.assignee
  }
  addEvent(state, {
    at,
    type: 'stop-check-in',
    routeId,
    stopId,
    taskId: task?.id,
    message: `${actor || '现场领用人'}已到达 ${context.point.plotId}·${context.point.siteName}。`,
  })
  return succeed('已签到到点', { stop })
}

export function startStop(
  state: GpsRetestState,
  routeId: string,
  stopId: string,
  actor = '陈岭',
  now?: string,
): ActionResult<StartStopData> {
  const context = findStopContext(state, routeId, stopId)
  if (!context) return fail('没有找到路线站点')
  const { route, stop, point, task } = context
  if (stop.status === 'completed') return fail('该站点已经办结，不能重复开始')

  const at = toIso(now)
  const firstStart = stop.status !== 'started'
  stop.status = 'started'
  stop.startedAt = stop.startedAt ?? at
  route.status = 'in_progress'
  route.startedAt = route.startedAt ?? at
  if (task) {
    if (task.status === 'pending') {
      task.status = 'claimed'
      task.claimedAt = at
    }
    if (task.status !== 'completed') {
      task.status = 'in_progress'
      task.startedAt = task.startedAt ?? at
    }
    if (actor) task.assignee = actor
  }

  if (firstStart) {
    addEvent(state, {
      at,
      type: 'stop-started',
      routeId,
      stopId,
      taskId: task?.id,
      message: `${actor || '到点人'}在手机发出开始复测请求：${point.plotId}·${point.siteName}。`,
    })
  }

  // 开始请求这一刻，同一物理点位上处于迟到队列的设备记录回传。
  const deliveredReadings = state.readings.filter(
    (reading) =>
      reading.pointId === point.id &&
      reading.locationKey === point.locationKey &&
      reading.deliveryStatus === 'pending-arrival',
  )
  for (const reading of deliveredReadings) {
    reading.deliveryStatus = 'received'
    reading.receivedAt = at
    if (reading.usage === 'original-measurement') reading.usage = 'original-measurement'
    addEvent(state, {
      at,
      type: 'late-reading-arrived',
      routeId,
      stopId,
      readingId: reading.id,
      message: `迟到定位记录回传：${reading.deviceRecordId}，精度 ±${reading.accuracyMeters ?? '未知'} 米，设备 ${reading.deviceId}。`,
    })
  }

  return succeed('开始复测请求已受理；迟到读数已进入核对', {
    route,
    stop,
    task,
    deliveredReadings,
    evaluation: evaluateStop(state, routeId, stopId),
  })
}

/* ------------------------------------------------------------------ */
/* 核对：达标读数能否抵销 + 冲突判断                                      */
/* ------------------------------------------------------------------ */

interface StopContext {
  route: RetestRoute
  stop: RouteStop
  point: RetestPoint
  task: RetestTask | null
}

function findStopContext(state: GpsRetestState, routeId: string, stopId: string): StopContext | null {
  const route = state.routes.find((item) => item.id === routeId)
  const stop = state.stops.find((item) => item.id === stopId && item.routeId === routeId)
  const point = stop ? state.points.find((item) => item.id === stop.pointId) : undefined
  if (!route || !stop || !point) return null
  const task = state.tasks.find((item) => item.id === route.taskId) ?? null
  return { route, stop, point, task }
}

export function evaluateStop(state: GpsRetestState, routeId: string, stopId: string): StopEvaluation {
  const context = findStopContext(state, routeId, stopId)
  if (!context) throw new Error('没有找到路线站点')
  const { route, stop, point } = context

  const sameLocationReadings = state.readings
    .filter((reading) => reading.locationKey === point.locationKey)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))

  const qualifiedReadings = sameLocationReadings.filter((reading) => {
    if (!canUseReadingForOffset(reading)) return false
    if (reading.adoptionState === 'adopted' && reading.adoptedStopId !== stop.id) return false
    return true
  })

  const lateReadings = sameLocationReadings.filter((reading) => {
    if (!stop.startedAt || !reading.receivedAt) return false
    return (
      Date.parse(reading.capturedAt) < Date.parse(stop.startedAt) &&
      Date.parse(reading.receivedAt) >= Date.parse(stop.startedAt)
    )
  })

  const conflictWithStartedRetest =
    stop.status === 'started' &&
    qualifiedReadings.some((reading) => lateReadings.some((late) => late.id === reading.id))

  const blockers: string[] = []
  const warnings: string[] = []
  for (const reading of qualifiedReadings) {
    if (reading.adoptionState === 'adopted' && reading.adoptedStopId === stop.id) {
      warnings.push(`读数 ${reading.deviceRecordId} 已被本站采用并办结。`)
    }
  }
  if (!qualifiedReadings.length) {
    blockers.push('同一地块/点位尚无可抵销待测的达标设备实测读数（精度需 ≤10 米）。')
  }
  if (sameLocationReadings.some((reading) => reading.coordinateSource === 'manual')) {
    warnings.push('存在手填坐标；手填坐标没有设备实测精度，不能用于抵销。')
  }
  if (conflictWithStartedRetest) {
    warnings.push('达标读数采集早于开始复测、却在开始后迟到；与已开始现场复测存在时序冲突，采用前需接手人核认。')
  }

  const canOffset = qualifiedReadings.length > 0
  const requiresHandoverConfirmation = canOffset && stop.status === 'started'
  let recommended: StopEvaluation['recommended'] = 'collect-new-reading'
  if (canOffset) {
    recommended = conflictWithStartedRetest ? 'supplement-confirmation' : 'offset-close'
  }

  return {
    route,
    stop,
    point,
    sameLocationReadings,
    qualifiedReadings,
    lateReadings,
    conflictWithStartedRetest,
    canOffset,
    requiresHandoverConfirmation,
    blockers,
    warnings,
    recommended,
  }
}

/* ------------------------------------------------------------------ */
/* 采用、补充证据核认、现场实测办结、追溯                                 */
/* ------------------------------------------------------------------ */

export interface AdoptReadingInput {
  routeId: string
  stopId: string
  readingId: string
  acceptedBy: string
  decision?: HandoverDecision
  note?: string
  now?: string
}

export function adoptReadingAndCloseStop(
  state: GpsRetestState,
  input: AdoptReadingInput,
): ActionResult<RouteTrace> {
  const context = findStopContext(state, input.routeId, input.stopId)
  if (!context) return fail('没有找到路线站点')
  const { route, stop } = context
  const reading = state.readings.find((item) => item.id === input.readingId)
  if (!reading) return fail('没有找到待采用的定位读数')
  if (reading.locationKey !== context.point.locationKey || reading.pointId !== context.point.id) {
    return fail('该读数不属于当前地块点位，不能跨地块/跨同名点采用')
  }
  if (!canUseReadingForOffset(reading)) {
    if (reading.coordinateSource === 'manual') {
      return fail('手填坐标不能冒充实测精度，不能作为达标读数办结')
    }
    return fail(`读数精度 ${reading.accuracyMeters ?? '缺失'} 米，未达到 ≤${ACCURACY_LIMIT_METERS} 米的抵销标准`)
  }
  if (reading.adoptionState === 'adopted' && reading.adoptedStopId !== stop.id) {
    return fail('该读数已被另一条路线采用，已有接手记录，不能重复作为有效采用笔')
  }
  const acceptedBy = input.acceptedBy.trim()
  if (!acceptedBy) return fail('请填写接手/核认人')

  const at = toIso(input.now)
  const decision: HandoverDecision = input.decision ?? 'offset-and-close'
  const handover: HandoverRecord = {
    id: nextId(state, 'HO', 'handover'),
    routeId: route.id,
    stopId: stop.id,
    readingId: reading.id,
    kind: 'route-adoption',
    decision,
    acceptedBy,
    acceptedAt: at,
    deviceId: reading.deviceId,
    note: input.note?.trim() || (decision === 'field-retest-adoption' ? '现场实测读数经接手人采用办结' : '达标读数经接手人核认后抵销待测'),
  }
  state.handovers.push(handover)

  reading.adoptionState = 'adopted'
  reading.adoptedRouteId = route.id
  reading.adoptedStopId = stop.id
  reading.usage = decision === 'field-retest-adoption' ? 'field-retest' : 'qualified-offset'

  stop.status = 'completed'
  stop.completedAt = at
  stop.adoptedReadingId = reading.id

  addEvent(state, {
    at,
    type: 'reading-adopted',
    routeId: route.id,
    stopId: stop.id,
    readingId: reading.id,
    message: `接手人${acceptedBy}采用读数 ${reading.deviceRecordId}（±${reading.accuracyMeters} 米），类型：${handover.decision}。`,
  })

  const allStops = state.stops.filter((item) => item.routeId === route.id)
  const routeCompleted = allStops.every((item) => item.status === 'completed')
  if (routeCompleted) {
    route.status = 'completed'
    route.completedAt = at
    const task = state.tasks.find((item) => item.id === route.taskId)
    if (task) {
      task.status = 'completed'
      task.completedAt = at
    }
    route.resolution = {
      kind: decision === 'field-retest-adoption' ? 'field-retest-close' : 'qualified-offset-close',
      readingId: reading.id,
      handoverId: handover.id,
      decidedBy: acceptedBy,
      decidedAt: at,
      summary: `实际采用 ${reading.deviceRecordId} 的 ±${reading.accuracyMeters} 米读数办结；两次来源均保留可查。`,
    }
    addEvent(state, {
      at,
      type: 'route-completed',
      routeId: route.id,
      taskId: route.taskId ?? undefined,
      message: `路线 ${route.code} 全部站点办结，任务同步结案。`,
    })
  } else {
    route.status = 'in_progress'
    addEvent(state, {
      at,
      type: 'stop-completed',
      routeId: route.id,
      stopId: stop.id,
      readingId: reading.id,
      message: `站点 ${stop.sequence} 已办结，路线仍有其他复测站点继续。`,
    })
  }

  return traceSucceed(
    state,
    route.id,
    routeCompleted ? '核对完成：达标读数已抵销待测，原复测路线办结' : '该站点已采用读数办结，路线继续',
  )
}

export interface AcknowledgeSupplementInput {
  routeId: string
  stopId: string
  readingId: string
  acceptedBy: string
  note?: string
  now?: string
}

export function acknowledgeSupplement(
  state: GpsRetestState,
  input: AcknowledgeSupplementInput,
): ActionResult<RouteTrace> {
  const context = findStopContext(state, input.routeId, input.stopId)
  if (!context) return fail('没有找到路线站点')
  const { route, stop } = context
  const reading = state.readings.find((item) => item.id === input.readingId)
  if (!reading) return fail('没有找到补报读数')
  if (reading.locationKey !== context.point.locationKey || reading.pointId !== context.point.id) {
    return fail('补报读数与当前路线点位不一致，不能作为本路线补充证据')
  }
  if (reading.coordinateSource !== 'device-gps' || !isQualifiedAccuracy(reading.accuracyMeters)) {
    return fail('补充证据必须是带设备实测精度的记录；手填坐标不能冒充实测精度')
  }
  if (stop.status !== 'started') {
    return fail('请先由到点人在手机发出开始复测请求，再处理已开始复测与补报冲突')
  }

  const existing = state.handovers.find(
    (handover) =>
      handover.routeId === route.id &&
      handover.stopId === stop.id &&
      handover.readingId === reading.id &&
      handover.kind === 'supplement-acknowledgement',
  )
  if (existing) {
    return traceSucceed(state, route.id, '该迟到读数已经接手核认为补充证据', true)
  }

  const acceptedBy = input.acceptedBy.trim()
  if (!acceptedBy) return fail('请填写接手核认人')
  const at = toIso(input.now)
  const handover: HandoverRecord = {
    id: nextId(state, 'HO', 'handover'),
    routeId: route.id,
    stopId: stop.id,
    readingId: reading.id,
    kind: 'supplement-acknowledgement',
    decision: 'supplement-only',
    acceptedBy,
    acceptedAt: at,
    deviceId: reading.deviceId,
    note: input.note?.trim() || '迟到 8 米读数仅核认为补充证据，不替代已开始的现场复测。',
  }
  state.handovers.push(handover)
  reading.adoptionState = 'evidence-accepted'
  reading.usage = 'supplementary-evidence'
  if (!stop.supplementReadingIds.includes(reading.id)) stop.supplementReadingIds.push(reading.id)
  if (!route.evidenceReadingIds.includes(reading.id)) route.evidenceReadingIds.push(reading.id)

  addEvent(state, {
    at,
    type: 'supplement-acknowledged',
    routeId: route.id,
    stopId: stop.id,
    readingId: reading.id,
    message: `接手人${acceptedBy}核认迟到读数 ${reading.deviceRecordId}（±${reading.accuracyMeters} 米）为补充证据；现场复测继续。`,
  })
  return traceSucceed(state, route.id, '已核认为补充证据，原已开始的现场复测继续办理')
}

export interface FieldReadingInput {
  routeId: string
  stopId: string
  longitude?: number
  latitude?: number
  accuracyMeters?: number
  deviceId?: string
  deviceRecordId?: string
  actor?: string
  note?: string
  now?: string
}

export function submitFieldReading(
  state: GpsRetestState,
  input: FieldReadingInput,
): ActionResult<{ reading: LocationReading }> {
  const context = findStopContext(state, input.routeId, input.stopId)
  if (!context) return fail('没有找到路线站点')
  if (context.stop.status !== 'started') return fail('请先开始现场复测，再提交本次实测读数')

  const at = toIso(input.now)
  const counter = state.counters.reading + 1
  const deviceRecordId = input.deviceRecordId?.trim() || `DEV-FIELD-${String(counter).padStart(4, '0')}-${context.stop.id}`
  if (findDuplicateDeviceReading(state, deviceRecordId)) {
    return fail('同一设备定位记录已提交，不能重复入库')
  }

  const reading: LocationReading = {
    id: `RD-FIELD-${String(counter).padStart(3, '0')}`,
    pointId: context.point.id,
    locationKey: context.point.locationKey,
    plotId: context.point.plotId,
    plotName: context.point.plotName,
    siteName: context.point.siteName,
    longitude: input.longitude ?? context.point.longitude,
    latitude: input.latitude ?? context.point.latitude,
    accuracyMeters: typeof input.accuracyMeters === 'number' ? input.accuracyMeters : 6,
    coordinateSource: 'device-gps',
    deviceId:
      input.deviceId ||
      (context.task ? `PHONE-${context.task.assignee}` : 'PHONE-FIELD'),
    deviceRecordId,
    capturedAt: at,
    receivedAt: at,
    deliveryStatus: 'received',
    usage: 'field-retest',
    adoptionState: 'available',
    adoptedRouteId: null,
    adoptedStopId: null,
    note: input.note?.trim() || '现场开始复测后提交的本次设备读数。',
  }
  state.counters.reading = counter
  state.readings.push(reading)
  addEvent(state, {
    at,
    type: 'field-reading-submitted',
    routeId: context.route.id,
    stopId: context.stop.id,
    readingId: reading.id,
    message: `现场提交本次复测读数 ${deviceRecordId}，精度 ±${reading.accuracyMeters ?? '未知'} 米。`,
  })
  return succeed('本次现场实测读数已入库', { reading })
}

/** 提交一条达标现场读数并立即由接手人采用办结，用于“补充证据后路线继续”的分支。 */
export function completeStopWithFieldReading(
  state: GpsRetestState,
  input: FieldReadingInput & { acceptedBy?: string },
): ActionResult<RouteTrace> {
  const submitted = submitFieldReading(state, input)
  if (!submitted.ok || !submitted.data) return fail<RouteTrace>(submitted.message)
  const adoption = adoptReadingAndCloseStop(state, {
    routeId: input.routeId,
    stopId: input.stopId,
    readingId: submitted.data.reading.id,
    acceptedBy: input.acceptedBy?.trim() || input.actor?.trim() || '陈岭',
    decision: 'field-retest-adoption',
    note: input.note,
    now: input.now,
  })
  return adoption
}

export function getRouteTrace(state: GpsRetestState, routeId: string): RouteTrace | null {
  const route = state.routes.find((item) => item.id === routeId)
  if (!route) return null
  const task = state.tasks.find((item) => item.id === route.taskId) ?? null
  const stops = state.stops
    .filter((stop) => stop.routeId === routeId)
    .sort((a, b) => a.sequence - b.sequence)
    .map((stop) => ({ stop, point: state.points.find((point) => point.id === stop.pointId)! }))
    .filter((item) => Boolean(item.point))

  const pointIds = new Set(stops.map((item) => item.point.id))
  const locationKeys = new Set(stops.map((item) => item.point.locationKey))
  const readings = state.readings
    .filter((reading) => pointIds.has(reading.pointId) || locationKeys.has(reading.locationKey))
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  const handovers = state.handovers
    .filter((handover) => handover.routeId === routeId)
    .sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt))
  const events = state.events
    .filter((event) => event.routeId === routeId)
    .sort((a, b) => a.at.localeCompare(b.at))

  const adoptedStop = stops.find((item) => item.stop.adoptedReadingId)?.stop
  const adoptedReading =
    state.readings.find((reading) => reading.id === adoptedStop?.adoptedReadingId) ??
    state.readings.find((reading) => reading.adoptedRouteId === routeId && reading.adoptionState === 'adopted') ??
    null
  const supplementReadings = state.readings.filter((reading) => route.evidenceReadingIds.includes(reading.id))

  return { route, task, stops, readings, handovers, events, adoptedReading, supplementReadings }
}

/** 深拷贝一份状态，供 UI / 测试在不触碰仓储内部状态时使用。 */
export function cloneState(state: GpsRetestState): GpsRetestState {
  return clone(state)
}

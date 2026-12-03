/**
 * GPS 复测工作流的本地仓储与动作入口。
 *
 * UI 只依赖这个服务；领域规则全部在 `domain/gps-retest.ts`。
 * 默认使用浏览器 localStorage，测试可注入内存 Storage。
 */
import {
  acknowledgeSupplement as acknowledgeSupplementDomain,
  adoptReadingAndCloseStop as adoptReadingAndCloseStopDomain,
  checkInStop as checkInStopDomain,
  completeStopWithFieldReading as completeStopWithFieldReadingDomain,
  createCandidateState,
  createDemoState,
  createRoute as createRouteDomain,
  dispatchRoute as dispatchRouteDomain,
  getRouteTrace,
  ingestDeviceReading as ingestDeviceReadingDomain,
  claimTask as claimTaskDomain,
  startStop as startStopDomain,
  submitFieldReading as submitFieldReadingDomain,
  GPS_RETEST_STORAGE_KEY,
  type AcknowledgeSupplementInput,
  type ActionResult,
  type AdoptReadingInput,
  type CreateRouteInput,
  type DispatchRouteInput,
  type FieldReadingInput,
  type GpsRetestState,
  type IngestReadingInput,
  type RouteTrace,
  type StartStopData,
} from '@/domain/gps-retest'

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
}

export class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.has(key) ? this.values.get(key)! : null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }
}

function browserStorage(): KeyValueStorage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage as unknown as KeyValueStorage
    }
  } catch {
    // 隐私模式或受限环境下落内存。
  }
  return new MemoryStorage()
}

function cloneState(state: GpsRetestState): GpsRetestState {
  return JSON.parse(JSON.stringify(state)) as GpsRetestState
}

export class GpsRetestService {
  private state: GpsRetestState

  constructor(
    private readonly storage: KeyValueStorage = browserStorage(),
    private readonly seedFactory: () => GpsRetestState = createDemoState,
    private readonly storageKey: string = GPS_RETEST_STORAGE_KEY,
  ) {
    this.state = this.readState()
  }

  private readState(): GpsRetestState {
    const raw = this.storage.getItem(this.storageKey)
    if (!raw) {
      const seed = this.seedFactory()
      this.writeState(seed)
      return seed
    }
    try {
      const parsed = JSON.parse(raw) as GpsRetestState
      if (
        parsed.version === 1 &&
        Array.isArray(parsed.points) &&
        Array.isArray(parsed.readings) &&
        Array.isArray(parsed.routes) &&
        Array.isArray(parsed.stops)
      ) {
        return parsed
      }
    } catch {
      // 损坏数据重新播种，避免页面卡死。
    }
    const seed = this.seedFactory()
    this.writeState(seed)
    return seed
  }

  private writeState(state: GpsRetestState): void {
    this.storage.setItem(this.storageKey, JSON.stringify(state))
  }

  /** 返回深拷贝，防止组件直接修改仓储内部状态。 */
  snapshot(): GpsRetestState {
    return cloneState(this.state)
  }

  getTrace(routeId: string): RouteTrace | null {
    return getRouteTrace(this.state, routeId)
  }

  resetDemo(): GpsRetestState {
    this.state = createDemoState()
    this.writeState(this.state)
    return this.snapshot()
  }

  resetCandidates(): GpsRetestState {
    this.state = createCandidateState()
    this.writeState(this.state)
    return this.snapshot()
  }

  clearStorage(): void {
    this.storage.removeItem?.(this.storageKey)
    this.state = this.readState()
  }

  private commit<TData>(
    mutate: (draft: GpsRetestState) => ActionResult<TData>,
  ): ActionResult<TData> {
    const draft = cloneState(this.state)
    const result = mutate(draft)
    if (result.ok) {
      this.state = draft
      this.writeState(draft)
    }
    return result
  }

  ingestReading(input: IngestReadingInput): ActionResult<{ reading: GpsRetestState['readings'][number]; duplicated: boolean }> {
    return this.commit((draft) => ingestDeviceReadingDomain(draft, input))
  }

  createRoute(input: CreateRouteInput): ActionResult<{
    route: GpsRetestState['routes'][number]
    stops: GpsRetestState['stops']
    duplicated: boolean
    warnings: string[]
  }> {
    return this.commit((draft) => createRouteDomain(draft, input))
  }

  dispatchRoute(input: DispatchRouteInput): ActionResult<{
    route: GpsRetestState['routes'][number]
    task: GpsRetestState['tasks'][number]
  }> {
    return this.commit((draft) => dispatchRouteDomain(draft, input))
  }

  claimTask(taskId: string, actor?: string, now?: string): ActionResult<{ task: GpsRetestState['tasks'][number] }> {
    return this.commit((draft) => claimTaskDomain(draft, taskId, actor, now))
  }

  checkInStop(
    routeId: string,
    stopId: string,
    actor?: string,
    now?: string,
  ): ActionResult<{ stop: GpsRetestState['stops'][number] }> {
    return this.commit((draft) => checkInStopDomain(draft, routeId, stopId, actor, now))
  }

  startStop(
    routeId: string,
    stopId: string,
    actor?: string,
    now?: string,
  ): ActionResult<StartStopData> {
    return this.commit((draft) => startStopDomain(draft, routeId, stopId, actor, now))
  }

  adoptReading(input: AdoptReadingInput): ActionResult<RouteTrace> {
    return this.commit((draft) => adoptReadingAndCloseStopDomain(draft, input))
  }

  acknowledgeSupplement(input: AcknowledgeSupplementInput): ActionResult<RouteTrace> {
    return this.commit((draft) => acknowledgeSupplementDomain(draft, input))
  }

  submitFieldReading(input: FieldReadingInput): ActionResult<{ reading: GpsRetestState['readings'][number] }> {
    return this.commit((draft) => submitFieldReadingDomain(draft, input))
  }

  completeWithFieldReading(input: FieldReadingInput & { acceptedBy?: string }): ActionResult<RouteTrace> {
    return this.commit((draft) => completeStopWithFieldReadingDomain(draft, input))
  }
}

/** 应用单例：Vue 页面与手机页共享同一个 localStorage 工作流。 */
export const gpsRetestService = new GpsRetestService()

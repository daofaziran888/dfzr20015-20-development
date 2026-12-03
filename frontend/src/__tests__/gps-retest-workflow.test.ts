/**
 * GPS 精度复测路线：筛选、幂等、地块隔离、迟到读数冲突与结案追溯测试。
 */
import { describe, expect, it } from 'vitest'

import {
  ACCURACY_LIMIT_METERS,
  DEMO_ROUTE_ID,
  DEMO_STOP_ID,
  LATE_8_READING_ID,
  NORTH_A01_POINT_ID,
  NORTH_B01_POINT_ID,
  POOR_80_READING_ID,
  accuracyClass,
  acknowledgeSupplement,
  adoptReadingAndCloseStop,
  checkInStop,
  claimTask,
  completeStopWithFieldReading,
  createCandidateState,
  createDemoState,
  createRoute,
  dispatchRoute,
  evaluateStop,
  getRouteTrace,
  ingestDeviceReading,
  isQualifiedAccuracy,
  planRouteStops,
  searchRetestPoints,
  startStop,
  type GpsRetestState,
} from '@/domain/gps-retest'
import { GpsRetestService, MemoryStorage } from '@/services/gps-retest-store'

const T0 = '2026-12-03T09:24:00+08:00'
const T1 = '2026-12-03T09:26:00+08:00'
const T2 = '2026-12-03T09:30:00+08:00'

function demoStarted(): GpsRetestState {
  const state = createDemoState()
  const started = startStop(state, DEMO_ROUTE_ID, DEMO_STOP_ID, '陈岭', T0)
  expect(started.ok).toBe(true)
  return state
}

describe('GPS 精度检索', () => {
  it('手机输入“北口”并选择精度差时，只筛出 B01 地块 80 米标点', () => {
    const state = createDemoState()
    const result = searchRetestPoints(state, '北口', 'poor')

    expect(result.map((point) => point.id)).toEqual([NORTH_B01_POINT_ID])
    expect(result[0].accuracyMeters).toBe(80)
    expect(accuracyClass(result[0])).toBe('poor')
  })

  it('“北口”同名但缺精度的 A01 手填坐标可通过缺精度条件查到', () => {
    const state = createDemoState()
    const result = searchRetestPoints(state, '北口', 'missing')

    expect(result.map((point) => point.id)).toEqual([NORTH_A01_POINT_ID])
    expect(result[0].coordinateSource).toBe('manual')
    expect(result[0].accuracyMeters).toBeNull()
  })

  it('缺精度和精度差两类结果都能独立查询', () => {
    const state = createCandidateState()

    const missing = searchRetestPoints(state, '', 'missing')
    const poor = searchRetestPoints(state, '', 'poor')

    expect(missing.map((point) => point.id).sort()).toEqual([
      'PNT-A01-BEIKOU-MANUAL',
      'PNT-B01-SOUTH-NOACC',
    ])
    expect(poor.map((point) => point.id).sort()).toEqual([
      'PNT-B01-BEIKOU-80',
      'PNT-B02-EAST-POOR',
    ])
  })

  it('手填坐标即使带数字精度也不能被判定为设备实测精度', () => {
    expect(accuracyClass({ coordinateSource: 'manual', accuracyMeters: 5 })).toBe('missing')
    expect(isQualifiedAccuracy(5)).toBe(true)
    expect(isQualifiedAccuracy(8)).toBe(true)
    expect(isQualifiedAccuracy(80)).toBe(false)
    expect(isQualifiedAccuracy(null)).toBe(false)
    expect(ACCURACY_LIMIT_METERS).toBe(10)
  })
})

describe('复测路线地块隔离与幂等', () => {
  it('同名北口分属 B01/A01 时规划为两个独立站点', () => {
    const state = createCandidateState()
    const plan = planRouteStops(state, [NORTH_B01_POINT_ID, NORTH_A01_POINT_ID])

    expect(plan).toHaveLength(2)
    expect(plan[0].point.plotId).toBe('PLOT-B01')
    expect(plan[1].point.plotId).toBe('PLOT-A01')
    expect(plan[0].key).not.toBe(plan[1].key)
    expect(plan[0].sameNameInOtherPlots.map((point) => point.id)).toContain(NORTH_A01_POINT_ID)
  })

  it('一条路线可包含两个同名北口站点，但不会合并标点', () => {
    const state = createCandidateState()
    const result = createRoute(
      state,
      { pointIds: [NORTH_B01_POINT_ID, NORTH_A01_POINT_ID], agronomist: '林禾', now: T0 },
    )

    expect(result.ok).toBe(true)
    expect(result.data?.stops).toHaveLength(2)
    expect(new Set(result.data?.stops.map((stop) => stop.pointId)).size).toBe(2)
    expect(result.data?.warnings.some((warning) => warning.includes('同名'))).toBe(true)
  })

  it('重复发送同一设备定位记录只入库一次，重复起单只返回同一路线', () => {
    const state = createCandidateState()
    const beforeReadings = state.readings.length

    const duplicateReading = ingestDeviceReading(state, {
      pointId: NORTH_B01_POINT_ID,
      longitude: 120.1588,
      latitude: 30.2912,
      accuracyMeters: 80,
      deviceId: 'PHONE-FIELD-07',
      deviceRecordId: 'DEV-GPS-20260928-B01-BEIKOU-80',
      now: T0,
    })
    expect(duplicateReading.ok).toBe(true)
    expect(duplicateReading.duplicated).toBe(true)
    expect(state.readings).toHaveLength(beforeReadings)

    const first = createRoute(state, { pointIds: [NORTH_B01_POINT_ID], now: T0 })
    expect(first.ok).toBe(true)
    expect(first.data?.duplicated).toBe(false)
    expect(first.data?.route.sourceDeviceRecordIds).toContain('DEV-GPS-20260928-B01-BEIKOU-80')
    expect(first.data?.route.sourceDeviceRecordIds).toContain('DEV-GPS-20261203-B01-BEIKOU-08')
    const firstRouteId = first.data?.route.id

    const second = createRoute(state, { pointIds: [NORTH_B01_POINT_ID], now: T0 })
    expect(second.ok).toBe(true)
    expect(second.duplicated).toBe(true)
    expect(second.data?.route.id).toBe(firstRouteId)
    expect(state.routes).toHaveLength(1)

    const sameRequest = createRoute(state, {
      pointIds: ['PNT-B02-EAST-POOR'],
      idempotencyKey: 'request-key-1',
      now: T0,
    })
    expect(sameRequest.ok).toBe(true)
    const requestRouteId = sameRequest.data?.route.id
    const retryRequest = createRoute(state, {
      pointIds: ['PNT-B02-EAST-POOR'],
      idempotencyKey: 'request-key-1',
      now: T0,
    })
    expect(retryRequest.data?.route.id).toBe(requestRouteId)
    expect(state.routes).toHaveLength(2)
  })
})

describe('北口 80 米与迟到 8 米剧本', () => {
  it('开始复测时迟到 8 米回传，评估为可抵销但存在时序冲突', () => {
    const state = createDemoState()
    expect(state.readings.find((reading) => reading.id === LATE_8_READING_ID)?.deliveryStatus).toBe(
      'pending-arrival',
    )

    const started = startStop(state, DEMO_ROUTE_ID, DEMO_STOP_ID, '陈岭', T0)
    expect(started.ok).toBe(true)
    expect(started.data?.deliveredReadings.map((reading) => reading.id)).toContain(LATE_8_READING_ID)

    const late = state.readings.find((reading) => reading.id === LATE_8_READING_ID)
    expect(late?.deliveryStatus).toBe('received')
    expect(late?.receivedAt).toBe(T0)

    const evaluation = evaluateStop(state, DEMO_ROUTE_ID, DEMO_STOP_ID)
    expect(evaluation.canOffset).toBe(true)
    expect(evaluation.qualifiedReadings.map((reading) => reading.id)).toEqual([LATE_8_READING_ID])
    expect(evaluation.conflictWithStartedRetest).toBe(true)
    expect(evaluation.requiresHandoverConfirmation).toBe(true)
  })

  it('采用迟到 8 米可直接抵销原 80 米待测并办结，保留两次来源和采用笔', () => {
    const state = demoStarted()

    const closed = adoptReadingAndCloseStop(state, {
      routeId: DEMO_ROUTE_ID,
      stopId: DEMO_STOP_ID,
      readingId: LATE_8_READING_ID,
      acceptedBy: '王敏',
      note: '核对同一手机同一点位的迟到高精度读数',
      now: T1,
    })

    expect(closed.ok).toBe(true)
    const trace = getRouteTrace(state, DEMO_ROUTE_ID)
    expect(trace?.route.status).toBe('completed')
    expect(trace?.task?.status).toBe('completed')
    expect(trace?.stops[0].stop.status).toBe('completed')
    expect(trace?.adoptedReading?.id).toBe(LATE_8_READING_ID)
    expect(trace?.readings.map((reading) => reading.id)).toContain(POOR_80_READING_ID)
    expect(trace?.readings.map((reading) => reading.id)).toContain(LATE_8_READING_ID)
    expect(trace?.handovers).toHaveLength(1)
    expect(trace?.handovers[0]).toMatchObject({
      readingId: LATE_8_READING_ID,
      acceptedBy: '王敏',
      decision: 'offset-and-close',
      kind: 'route-adoption',
    })

    const adopted = state.readings.find((reading) => reading.id === LATE_8_READING_ID)
    expect(adopted?.adoptionState).toBe('adopted')
    expect(adopted?.adoptedRouteId).toBe(DEMO_ROUTE_ID)
    expect(adopted?.usage).toBe('qualified-offset')
  })

  it('80 米精度差读数不能冒充达标读数办结', () => {
    const state = demoStarted()
    const rejected = adoptReadingAndCloseStop(state, {
      routeId: DEMO_ROUTE_ID,
      stopId: DEMO_STOP_ID,
      readingId: POOR_80_READING_ID,
      acceptedBy: '王敏',
      now: T1,
    })

    expect(rejected.ok).toBe(false)
    expect(rejected.message).toContain('未达到')
    expect(state.handovers).toHaveLength(0)
    expect(state.stops[0].status).toBe('started')
  })

  it('8 米可先由接手人核认为补充证据，路线继续；后续现场实测办结后仍可追溯全部来源', () => {
    const state = demoStarted()

    const acknowledged = acknowledgeSupplement(state, {
      routeId: DEMO_ROUTE_ID,
      stopId: DEMO_STOP_ID,
      readingId: LATE_8_READING_ID,
      acceptedBy: '周岚',
      note: '迟到读数先作为补充证据，不替代已开始复测',
      now: T1,
    })
    expect(acknowledged.ok).toBe(true)

    const afterAck = getRouteTrace(state, DEMO_ROUTE_ID)
    expect(afterAck?.route.status).toBe('in_progress')
    expect(afterAck?.task?.status).toBe('in_progress')
    expect(afterAck?.stops[0].stop.status).toBe('started')
    expect(afterAck?.supplementReadings.map((reading) => reading.id)).toContain(LATE_8_READING_ID)
    expect(afterAck?.handovers[0].decision).toBe('supplement-only')

    const completed = completeStopWithFieldReading(state, {
      routeId: DEMO_ROUTE_ID,
      stopId: DEMO_STOP_ID,
      accuracyMeters: 6,
      deviceId: 'PHONE-FIELD-07',
      deviceRecordId: 'DEV-FIELD-TEST-0001',
      acceptedBy: '陈岭',
      now: T2,
    })
    expect(completed.ok).toBe(true)

    const trace = getRouteTrace(state, DEMO_ROUTE_ID)
    expect(trace?.route.status).toBe('completed')
    expect(trace?.adoptedReading?.deviceRecordId).toBe('DEV-FIELD-TEST-0001')
    expect(trace?.readings.map((reading) => reading.id)).toEqual(
      expect.arrayContaining([POOR_80_READING_ID, LATE_8_READING_ID, 'RD-FIELD-001']),
    )
    expect(trace?.handovers).toHaveLength(2)
    expect(trace?.handovers.map((handover) => handover.kind)).toEqual([
      'supplement-acknowledgement',
      'route-adoption',
    ])
  })
})

describe('任务派发与持久化', () => {
  it('候选路线可派发、领用、签到并开始，未含迟到队列时不回传读数', () => {
    const state = createCandidateState()
    const created = createRoute(state, { pointIds: ['PNT-B02-EAST-POOR'], now: T0 })
    const routeId = created.data!.route.id

    const dispatched = dispatchRoute(state, {
      routeId,
      assignee: '王五',
      dispatcher: '王敏',
      now: T0,
    })
    expect(dispatched.ok).toBe(true)

    const taskId = dispatched.data!.task.id
    expect(claimTask(state, taskId, '王五', T0).ok).toBe(true)
    const stopId = state.stops.find((stop) => stop.routeId === routeId)!.id
    expect(checkInStop(state, routeId, stopId, '王五', T0).ok).toBe(true)
    const started = startStop(state, routeId, stopId, '王五', T0)
    expect(started.ok).toBe(true)
    expect(started.data?.deliveredReadings).toHaveLength(0)
  })

  it('服务仓储刷新后仍能找到两次来源、接手记录和实际采用的 8 米笔', () => {
    const storage = new MemoryStorage()
    const firstService = new GpsRetestService(storage, createDemoState)

    const started = firstService.startStop(DEMO_ROUTE_ID, DEMO_STOP_ID, '陈岭', T0)
    expect(started.ok).toBe(true)
    const closed = firstService.adoptReading({
      routeId: DEMO_ROUTE_ID,
      stopId: DEMO_STOP_ID,
      readingId: LATE_8_READING_ID,
      acceptedBy: '王敏',
      now: T1,
    })
    expect(closed.ok).toBe(true)

    const secondService = new GpsRetestService(storage, createDemoState)
    const snapshot = secondService.snapshot()
    expect(snapshot.routes.find((route) => route.id === DEMO_ROUTE_ID)?.status).toBe('completed')

    const trace = secondService.getTrace(DEMO_ROUTE_ID)
    expect(trace?.adoptedReading?.id).toBe(LATE_8_READING_ID)
    expect(trace?.readings.map((reading) => reading.id)).toEqual(
      expect.arrayContaining([POOR_80_READING_ID, LATE_8_READING_ID]),
    )
    expect(trace?.handovers).toHaveLength(1)
  })
})

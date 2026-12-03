<template>
  <main class="mobile-retest" data-testid="mobile-gps-page">
    <header class="m-header">
      <RouterLink class="back-link" to="/gps-retest" data-testid="mobile-back-dispatch">← 任务派发工作台</RouterLink>
      <h1>手机 GPS 复测</h1>
      <p>按精度筛出待复测标点，选择路线后交任务派发；到点开始时接收迟到定位记录。</p>
    </header>

    <output v-if="message" class="m-notice success" aria-live="polite" data-testid="mobile-message">{{ message }}</output>
    <output v-if="error" class="m-notice error" aria-live="assertive" data-testid="mobile-error">{{ error }}</output>

    <section class="m-card scenario-card" data-testid="mobile-scenario">
      <div class="m-card-head">
        <h2>北口复测任务</h2>
        <button class="m-link" type="button" data-testid="mobile-reset-demo" @click="resetDemo">重置剧本</button>
      </div>

      <template v-if="trace">
        <div class="m-kv">
          <span>路线</span><strong>{{ trace.route.code }}</strong>
        </div>
        <div class="m-kv">
          <span>任务 / 领用人</span>
          <strong>{{ trace.task?.code ?? '未派发' }} / {{ trace.task?.assignee ?? '—' }}</strong>
        </div>
        <div v-for="item in trace.stops" :key="item.stop.id" class="m-stop" :data-testid="`mobile-stop-${item.stop.id}`">
          <div class="m-stop-title">
            <strong>{{ item.point.plotId }} · {{ item.point.siteName }}</strong>
            <span class="m-pill" :data-status="item.stop.status">{{ stopStatusLabel(item.stop.status) }}</span>
          </div>
          <p>{{ item.point.name }}</p>
          <p class="m-muted">签到 {{ formatTime(item.stop.checkInAt) }}｜开始 {{ formatTime(item.stop.startedAt) }}</p>

          <div v-if="pendingLateReadings(item.stop.id).length" class="late-pending" data-testid="mobile-late-pending">
            有 {{ pendingLateReadings(item.stop.id).length }} 笔先前采集的设备读数待回传（含 ±8m）。
          </div>

          <button
            v-if="item.stop.status === 'pending'"
            class="m-btn secondary"
            type="button"
            data-testid="mobile-checkin"
            @click="checkIn(item.stop.id)"
          >
            我已到北口，签到
          </button>
          <button
            v-if="item.stop.status !== 'completed'"
            class="m-btn primary"
            type="button"
            data-testid="mobile-start"
            @click="startMeasurement(item.stop.id)"
          >
            {{ item.stop.status === 'started' ? '再次发送开始复测请求' : '到点开始测量' }}
          </button>

          <div
            v-for="reading in arrivedLateReadings(item.stop.id)"
            :key="reading.id"
            class="late-reading"
            data-testid="mobile-late-reading"
          >
            <strong>迟到读数回传：±{{ reading.accuracyMeters }} 米</strong>
            <p>{{ reading.deviceRecordId }}｜{{ reading.deviceId }}</p>
            <p class="m-muted">先前采集 {{ formatTime(reading.capturedAt) }}，此刻回传 {{ formatTime(reading.receivedAt) }}</p>
            <p>{{ reading.note }}</p>
          </div>

          <div v-if="item.stop.status === 'completed'" class="closed-box" data-testid="mobile-closed">
            本站已办结，实际采用：{{ readingById(item.stop.adoptedReadingId)?.deviceRecordId }}
            （±{{ readingById(item.stop.adoptedReadingId)?.accuracyMeters }}m）
          </div>
        </div>

        <RouterLink
          class="m-btn primary block"
          :to="{ path: '/gps-retest', query: { route: trace.route.id } }"
          data-testid="mobile-go-dispatch"
        >
          回到任务派发办理结案与核对
        </RouterLink>
      </template>
      <div v-else class="m-empty">当前没有复测路线。可在下方按精度筛选并生成路线。</div>
    </section>

    <section class="m-card">
      <h2>按精度起单</h2>
      <label class="m-field">
        <span>搜索点位 / 地块 / 名称</span>
        <input v-model="keyword" data-testid="mobile-search-input" placeholder="例如：北口" />
      </label>
      <div class="m-chips" role="group" aria-label="精度筛选">
        <button type="button" :class="{ active: filter === '' }" @click="filter = ''">全部</button>
        <button type="button" class="missing" :class="{ active: filter === 'missing' }" data-testid="mobile-filter-missing" @click="filter = 'missing'">
          缺精度
        </button>
        <button type="button" class="poor" :class="{ active: filter === 'poor' }" data-testid="mobile-filter-poor" @click="filter = 'poor'">
          精度差
        </button>
      </div>

      <div class="m-candidate-list">
        <label
          v-for="point in candidates"
          :key="point.id"
          class="m-candidate"
          :class="{ selected: selectedIds.includes(point.id) }"
          :data-testid="`mobile-candidate-${point.id}`"
        >
          <input type="checkbox" :checked="selectedIds.includes(point.id)" @change="toggle(point.id)" />
          <span class="m-candidate-body">
            <span class="m-candidate-title">
              <strong>{{ point.siteName }}</strong>
              <small>{{ point.plotId }} · {{ point.plotName }}</small>
            </span>
            <span class="m-candidate-name">{{ point.name }}</span>
            <span class="m-badge" :class="badgeClass(point)">{{ accuracyLabel(point) }}</span>
          </span>
        </label>
        <div v-if="!candidates.length" class="m-empty">没有符合筛选条件的标点。</div>
      </div>

      <label class="m-field">
        <span>路线名称（可选）</span>
        <input v-model="routeName" placeholder="例如：12月3日北区北口复测线" />
      </label>
      <label class="m-field">
        <span>农技员</span>
        <input v-model="agronomist" placeholder="林禾" />
      </label>
      <button class="m-btn primary block" type="button" data-testid="mobile-create-route" :disabled="!selectedIds.length" @click="createRoute">
        选出定位复测路线（{{ selectedIds.length }}）
      </button>
      <p class="m-tip">同名点位若分属不同地块，会保留为不同站点，不会合并。重复提交同一设备记录会被幂等拦截。</p>
    </section>

    <section class="m-card source-card">
      <h2>来源追溯</h2>
      <p v-if="trace">
        当前路线关联 {{ trace.readings.length }} 笔来源；实际采用：
        <strong>{{ trace.adoptedReading ? `${trace.adoptedReading.deviceRecordId}（±${trace.adoptedReading.accuracyMeters}m）` : '待结案' }}</strong>
      </p>
      <ul class="m-source-list">
        <li v-for="reading in trace?.readings ?? []" :key="reading.id">
          <strong>{{ reading.deviceRecordId }}</strong>
          <span>{{ reading.coordinateSource === 'manual' ? '手填坐标' : `±${reading.accuracyMeters ?? '缺失'}m` }} · {{ reading.siteName }}</span>
          <em>{{ adoptionLabel(reading) }}</em>
        </li>
      </ul>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import {
  DEMO_ROUTE_ID,
  accuracyClass,
  getRouteTrace,
  searchRetestPoints,
  type AccuracyFilter,
  type GpsRetestState,
  type LocationReading,
  type RetestPoint,
} from '@/domain/gps-retest'
import { gpsRetestService } from '@/services/gps-retest-store'

const state = ref<GpsRetestState>(gpsRetestService.snapshot())
const activeRouteId = ref(state.value.routes.find((route) => route.id === DEMO_ROUTE_ID)?.id ?? state.value.routes[0]?.id ?? '')
const keyword = ref('北口')
const filter = ref<AccuracyFilter>('poor')
const selectedIds = ref<string[]>([])
const routeName = ref('')
const agronomist = ref('林禾')
const message = ref('')
const error = ref('')

const candidates = computed(() => searchRetestPoints(state.value, keyword.value, filter.value))
const trace = computed(() => (activeRouteId.value ? getRouteTrace(state.value, activeRouteId.value) : null))

function refresh(): void {
  state.value = gpsRetestService.snapshot()
  if (!activeRouteId.value && state.value.routes.length) {
    activeRouteId.value = state.value.routes[0].id
  }
}

function toggle(pointId: string): void {
  const index = selectedIds.value.indexOf(pointId)
  if (index >= 0) selectedIds.value.splice(index, 1)
  else selectedIds.value.push(pointId)
}

function checkIn(stopId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.checkInStop(trace.value.route.id, stopId, '陈岭', new Date().toISOString())
  if (result.ok) {
    error.value = ''
    message.value = result.message
    refresh()
  } else {
    error.value = result.message
  }
}

function startMeasurement(stopId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.startStop(trace.value.route.id, stopId, '陈岭', new Date().toISOString())
  if (result.ok) {
    error.value = ''
    const count = result.data?.deliveredReadings.length ?? 0
    message.value = count
      ? `开始请求已发出，${count} 笔迟到定位记录已回传，请回任务派发核对。`
      : result.message
    refresh()
  } else {
    error.value = result.message
  }
}

function createRoute(): void {
  const result = gpsRetestService.createRoute({
    pointIds: selectedIds.value,
    name: routeName.value,
    agronomist: agronomist.value,
  })
  if (!result.ok) {
    error.value = result.message
    message.value = ''
    return
  }
  message.value = result.message
  error.value = ''
  refresh()
  if (result.data?.route.id) activeRouteId.value = result.data.route.id
  if (!result.data?.duplicated) selectedIds.value = []
}

function resetDemo(): void {
  state.value = gpsRetestService.resetDemo()
  activeRouteId.value = DEMO_ROUTE_ID
  keyword.value = '北口'
  filter.value = 'poor'
  selectedIds.value = []
  message.value = '剧本已重置：手机筛选北口 80 米标点，等待到点开始。'
  error.value = ''
}

function pendingLateReadings(stopId: string): LocationReading[] {
  const stop = trace.value?.stops.find((item) => item.stop.id === stopId)?.stop
  if (!stop || !trace.value) return []
  const pointId = trace.value.stops.find((item) => item.stop.id === stopId)?.point.id
  return state.value.readings.filter(
    (reading) => reading.pointId === pointId && reading.deliveryStatus === 'pending-arrival',
  )
}

function arrivedLateReadings(stopId: string): LocationReading[] {
  const pointId = trace.value?.stops.find((item) => item.stop.id === stopId)?.point.id
  return state.value.readings.filter(
    (reading) =>
      reading.pointId === pointId &&
      reading.deviceRecordId.includes('B01-BEIKOU-08') &&
      reading.deliveryStatus === 'received',
  )
}

function readingById(id: string | null | undefined): LocationReading | undefined {
  return state.value.readings.find((reading) => reading.id === id)
}

function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function stopStatusLabel(status: string): string {
  return { pending: '待到场', arrived: '已到点', started: '已开始', completed: '已办结' }[status] ?? status
}

function accuracyLabel(point: RetestPoint): string {
  const cls = accuracyClass(point)
  if (cls === 'missing') return point.coordinateSource === 'manual' ? '手填坐标 · 缺精度' : '精度缺失'
  if (cls === 'poor') return `精度差 ±${point.accuracyMeters}m`
  return `达标 ±${point.accuracyMeters}m`
}

function badgeClass(point: RetestPoint): string {
  return `m-badge accuracy-${accuracyClass(point)}`
}

function adoptionLabel(reading: LocationReading): string {
  if (reading.adoptionState === 'adopted') return '实际采用'
  if (reading.adoptionState === 'evidence-accepted') return '补充证据已核认'
  if (reading.deliveryStatus === 'pending-arrival') return '迟到待回传'
  return '来源保留'
}
</script>

<style scoped>
.mobile-retest {
  min-height: 100dvh;
  max-width: 680px;
  margin: 0 auto;
  padding: max(18px, env(safe-area-inset-top)) 14px 42px;
  background: #f2f5f0;
  color: #192e27;
  font-family: "Inter", "PingFang SC", "Microsoft YaHei", sans-serif;
}
.m-header { margin-bottom: 14px; }
.back-link { display: inline-block; color: #175849; font-size: 13px; font-weight: 700; text-decoration: none; margin-bottom: 8px; }
.m-header h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -.04em; }
.m-header p { margin: 0; color: #50665e; font-size: 13px; line-height: 1.65; }
.m-card { background: #fff; border: 1px solid #cfdbd5; border-radius: 16px; padding: 16px; margin: 14px 0; box-shadow: 0 8px 24px rgba(23, 60, 50, .06); }
.m-card h2 { margin: 0 0 12px; font-size: 19px; }
.m-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.m-link { border: 0; background: none; color: #175849; font-weight: 700; font-size: 13px; padding: 0; min-height: auto; }
.m-notice { display: block; border-radius: 12px; padding: 11px 13px; font-size: 13px; margin: 10px 0; border: 1px solid; }
.m-notice.success { background: #e9f6ef; border-color: #a7d8bd; color: #176144; }
.m-notice.error { background: #fdeceb; border-color: #f0b4ae; color: #9f2b22; }
.m-kv { display: grid; grid-template-columns: 92px 1fr; gap: 8px; font-size: 13px; padding: 7px 0; border-bottom: 1px solid #edf2ef; }
.m-kv span { color: #60756d; }
.m-stop { border-top: 1px solid #d7e1dc; padding-top: 12px; margin-top: 12px; }
.m-stop-title { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.m-stop-title strong { font-size: 16px; }
.m-stop p { margin: 6px 0; font-size: 13px; line-height: 1.55; }
.m-muted { color: #60756d !important; font-size: 12px !important; }
.m-pill { border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; background: #eef2f7; color: #475467; white-space: nowrap; }
.m-pill[data-status='arrived'] { background: #fef0c7; color: #9a6700; }
.m-pill[data-status='started'] { background: #dcfae6; color: #067647; }
.m-pill[data-status='completed'] { background: #d1fadf; color: #027a48; }
.m-btn { min-height: 46px; border-radius: 11px; border: 1px solid #175849; padding: 10px 14px; font: inherit; font-weight: 700; cursor: pointer; margin-top: 9px; }
.m-btn.primary { background: #175849; color: #fff; }
.m-btn.secondary { background: #edf2ef; color: #173c32; border-color: #9eafa4; }
.m-btn.block { width: 100%; display: flex; align-items: center; justify-content: center; text-decoration: none; }
.m-btn:disabled { opacity: .55; cursor: not-allowed; }
.late-pending { margin-top: 10px; padding: 10px; border: 1px dashed #d4a017; background: #fffaf0; border-radius: 10px; color: #8a5a00; font-size: 12px; font-weight: 700; }
.late-reading { margin-top: 10px; padding: 12px; border: 1px solid #e6c96a; background: #fffdf2; border-radius: 12px; }
.late-reading strong { color: #8a5a00; }
.closed-box { margin-top: 10px; padding: 10px; border-radius: 10px; background: #e9f6ef; color: #176144; font-size: 13px; font-weight: 700; }
.m-field { display: grid; gap: 5px; margin: 10px 0; font-size: 13px; font-weight: 700; }
.m-field input { width: 100%; border: 1px solid #9eafa4; border-radius: 9px; padding: 11px 12px; font: inherit; font-weight: 400; }
.m-chips { display: flex; gap: 7px; flex-wrap: wrap; margin: 8px 0 12px; }
.m-chips button { min-height: 38px; border-radius: 999px; border: 1px solid #cfdbd5; background: #f6f9f7; color: #315044; padding: 7px 14px; font-weight: 700; font-size: 13px; }
.m-chips button.active { background: #175849; color: #fff; border-color: #175849; }
.m-chips button.poor.active { background: #b42318; border-color: #b42318; }
.m-chips button.missing.active { background: #9a6700; border-color: #9a6700; }
.m-candidate-list { display: flex; flex-direction: column; gap: 9px; }
.m-candidate { display: flex; gap: 10px; border: 1px solid #d7e1dc; border-radius: 12px; padding: 11px; background: #fbfdfc; cursor: pointer; }
.m-candidate.selected { border-color: #175849; box-shadow: 0 0 0 2px rgba(23, 88, 73, .14); background: #f2f8f4; }
.m-candidate input { width: 20px; height: 20px; margin-top: 3px; accent-color: #175849; }
.m-candidate-body { display: grid; gap: 5px; min-width: 0; }
.m-candidate-title { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.m-candidate-title small { color: #60756d; font-size: 11px; text-align: right; }
.m-candidate-name { font-size: 13px; font-weight: 600; }
.m-badge { justify-self: start; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; }
.accuracy-poor { background: #fee4e2; color: #b42318; }
.accuracy-missing { background: #fef0c7; color: #8a5a00; }
.accuracy-qualified { background: #dcfae6; color: #176144; }
.m-empty { padding: 18px; text-align: center; color: #60756d; font-size: 13px; border: 1px dashed #b9c8c1; border-radius: 10px; }
.m-tip { color: #60756d; font-size: 12px; line-height: 1.6; margin: 10px 0 0; }
.source-card p { font-size: 13px; }
.m-source-list { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 8px; }
.m-source-list li { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; border-top: 1px solid #edf2ef; padding-top: 8px; font-size: 12px; }
.m-source-list strong { font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
.m-source-list span { color: #60756d; }
.m-source-list em { grid-column: 2; grid-row: 1 / span 2; align-self: center; font-style: normal; font-weight: 700; color: #176144; white-space: nowrap; }
@media (max-width: 420px) {
  .m-header h1 { font-size: 24px; }
  .m-card { padding: 14px; border-radius: 14px; }
  .m-candidate-title { flex-direction: column; gap: 2px; }
  .m-candidate-title small { text-align: left; }
}
</style>

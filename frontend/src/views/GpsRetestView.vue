<template>
  <section class="retest-page" data-testid="gps-retest-page">
    <header class="retest-header">
      <div class="retest-title">
        <p class="eyebrow">GPS 标点 / 精度复测 / 任务派发</p>
        <h2>按精度起单，核对迟到读数并结案</h2>
        <p class="page-desc">
          缺精度与精度差分别检索；手填坐标不提供实测精度。路线按“地块 + 点位”隔离，
          同名“北口”在不同地块不会合并；同一设备定位记录重复发送不会产生两份有效路线。
        </p>
      </div>
      <div class="header-actions">
        <RouterLink class="btn" data-testid="open-mobile-entry" to="/m/gps-retest">📱 手机复测入口</RouterLink>
        <button class="btn" data-testid="reset-demo" type="button" @click="resetDemo">恢复北口剧本</button>
        <button class="btn ghost" data-testid="reset-candidates" type="button" @click="resetCandidates">清空路线重新起单</button>
      </div>
    </header>

    <div v-if="message" class="notice success" role="status" data-testid="workflow-message">
      {{ message }}
    </div>
    <div v-if="error" class="notice error" role="alert" data-testid="workflow-error">{{ error }}</div>

    <section class="panel" aria-labelledby="candidate-title">
      <div class="panel-title-row">
        <h3 id="candidate-title">1. 按精度筛选，农技员选择复测路线</h3>
        <span class="muted">已选 {{ selectedPointIds.length }} 个标点</span>
      </div>

      <form class="retest-filters" @submit.prevent="refresh">
        <input
          v-model="keyword"
          class="search-input"
          data-testid="gps-search-input"
          placeholder="搜索点位、地块、编号；输入“北口”"
          aria-label="搜索 GPS 标点"
        />
        <div class="chip-group" role="group" aria-label="精度结果筛选">
          <button
            type="button"
            class="chip"
            :class="{ active: accuracyFilter === '' }"
            data-testid="filter-all"
            @click="accuracyFilter = ''"
          >
            全部
          </button>
          <button
            type="button"
            class="chip missing"
            :class="{ active: accuracyFilter === 'missing' }"
            data-testid="filter-missing"
            @click="accuracyFilter = 'missing'"
          >
            缺精度（{{ countByClass('missing') }}）
          </button>
          <button
            type="button"
            class="chip poor"
            :class="{ active: accuracyFilter === 'poor' }"
            data-testid="filter-poor"
            @click="accuracyFilter = 'poor'"
          >
            精度差（{{ countByClass('poor') }}）
          </button>
          <button
            type="button"
            class="chip qualified"
            :class="{ active: accuracyFilter === 'qualified' }"
            data-testid="filter-qualified"
            @click="accuracyFilter = 'qualified'"
          >
            已达标
          </button>
        </div>
        <button class="btn primary" type="submit">刷新</button>
      </form>

      <div class="candidate-grid" data-testid="candidate-grid">
        <label
          v-for="point in candidates"
          :key="point.id"
          class="candidate-card"
          :class="{ selected: selectedPointIds.includes(point.id) }"
          :data-testid="`candidate-${point.id}`"
        >
          <input
            type="checkbox"
            :checked="selectedPointIds.includes(point.id)"
            :data-testid="`select-${point.id}`"
            @change="togglePoint(point.id)"
          />
          <div class="candidate-body">
            <div class="candidate-heading">
              <strong>{{ point.siteName }}</strong>
              <span>{{ point.plotId }} · {{ point.plotName }}</span>
            </div>
            <p class="candidate-name">{{ point.name }}</p>
            <div class="meta-line">
              <span>{{ point.markerCode }}</span>
              <span>坐标 {{ point.longitude }}, {{ point.latitude }}</span>
              <span>负责人 {{ point.owner }}</span>
            </div>
            <span class="accuracy-badge" :class="badgeClass(point)" :data-testid="`accuracy-${point.id}`">
              {{ accuracyLabel(point) }}
            </span>
            <p v-if="sameNameWarning(point)" class="same-name-warning">
              ⚠ 另有同名“{{ point.siteName }}”位于 {{ sameNameWarning(point) }}，路线将分别建站。
            </p>
          </div>
        </label>
        <div v-if="!candidates.length" class="empty-state">没有符合检索条件的 GPS 标点。</div>
      </div>

      <div class="create-route-row">
        <input v-model="routeName" placeholder="复测路线名称（留空自动按地块/点位生成）" data-testid="route-name-input" />
        <input v-model="agronomist" placeholder="农技员/起单人" data-testid="agronomist-input" />
        <button
          class="btn primary"
          data-testid="create-route"
          type="button"
          :disabled="busy || selectedPointIds.length === 0"
          @click="createRoute"
        >
          {{ busy ? '处理中…' : '生成定位复测路线' }}
        </button>
      </div>
    </section>

    <section class="panel" aria-labelledby="routes-title">
      <h3 id="routes-title">2. 路线列表与任务派发</h3>
      <div class="route-list">
        <article
          v-for="route in routes"
          :key="route.id"
          class="route-card"
          :class="{ active: route.id === selectedRouteId }"
          :data-testid="`route-card-${route.id}`"
        >
          <div class="route-card-head">
            <div class="route-code">
              <strong>{{ route.code }}</strong>
              <span class="status-pill" :data-status="route.status">{{ routeStatusLabel(route.status) }}</span>
            </div>
            <button class="link" type="button" :data-testid="`view-route-${route.id}`" @click="selectRoute(route.id)">
              查看关联路线 / 结案
            </button>
          </div>
          <p>{{ route.name }}；农技员 {{ route.agronomist }}</p>
          <ul class="stop-chips">
            <li v-for="stop in stopsForRoute(route.id)" :key="stop.id">
              <span>{{ pointFor(stop.pointId)?.plotId }} / {{ pointFor(stop.pointId)?.siteName }}</span>
              <em>{{ stopStatusLabel(stop.status) }}</em>
            </li>
          </ul>
          <div v-if="route.status === 'draft'" class="dispatch-row">
            <input v-model="assigneeInput" placeholder="现场领用人，如：陈岭" data-testid="assignee-input" />
            <input v-model="dispatcherInput" placeholder="派发人，如：王敏" data-testid="dispatcher-input" />
            <button class="btn primary" type="button" :data-testid="`dispatch-${route.id}`" @click="dispatchRoute(route.id)">
              派发给现场人
            </button>
          </div>
          <div v-if="taskForRoute(route.id)" class="task-line">
            关联任务 {{ taskForRoute(route.id)?.code }}｜领用人 {{ taskForRoute(route.id)?.assignee }}｜
            任务状态 {{ taskStatusLabel(taskForRoute(route.id)?.status ?? '') }}
          </div>
          <div v-if="route.resolution" class="resolution-line">
            结案结论：{{ route.resolution.summary }}
          </div>
        </article>
        <div v-if="!routes.length" class="empty-state">还没有复测路线。先在上方勾选标点并生成路线。</div>
      </div>
    </section>

    <section v-if="trace" class="panel detail-panel" :data-testid="`route-detail-${trace.route.id}`">
      <div class="panel-title-row">
        <h3>3. 任务领用查看、冲突核对与办理结案</h3>
        <span class="status-pill" :data-status="trace.route.status">{{ routeStatusLabel(trace.route.status) }}</span>
      </div>

      <div class="route-summary-grid">
        <div><span>复测路线</span><strong>{{ trace.route.code }} · {{ trace.route.name }}</strong></div>
        <div><span>关联任务</span><strong>{{ trace.task?.code ?? '尚未派发' }} · {{ trace.task?.assignee ?? '—' }}</strong></div>
        <div>
          <span>实际采用读数</span>
          <strong v-if="trace.adoptedReading">
            {{ trace.adoptedReading.deviceRecordId }}（±{{ trace.adoptedReading.accuracyMeters ?? '—' }}m）
          </strong>
          <strong v-else>尚未采用</strong>
        </div>
      </div>

      <article
        v-for="item in trace.stops"
        :key="item.stop.id"
        class="stop-detail"
        :data-testid="`stop-detail-${item.stop.id}`"
      >
        <header class="stop-head">
          <h4>{{ item.stop.sequence }}. {{ item.point.plotId }} · {{ item.point.plotName }} · {{ item.point.siteName }}</h4>
          <span class="status-pill" :data-status="item.stop.status">{{ stopStatusLabel(item.stop.status) }}</span>
        </header>
        <p class="muted">
          {{ item.point.name }}｜隔离键 {{ item.point.locationKey }}｜到点 {{ formatTime(item.stop.checkInAt) }}｜
          开始 {{ formatTime(item.stop.startedAt) }}｜办结 {{ formatTime(item.stop.completedAt) }}
        </p>

        <div v-if="evaluationFor(item.stop.id)?.blockers.length || evaluationFor(item.stop.id)?.warnings.length" class="evaluation-box">
          <p v-for="blocker in evaluationFor(item.stop.id)?.blockers" :key="blocker" class="blocker">✕ {{ blocker }}</p>
          <p v-for="warning in evaluationFor(item.stop.id)?.warnings" :key="warning" class="warning">！ {{ warning }}</p>
          <p class="recommend">
            系统核对建议：
            <strong>{{ recommendationLabel(evaluationFor(item.stop.id)?.recommended ?? 'collect-new-reading') }}</strong>
          </p>
        </div>

        <div class="reading-timeline">
          <article
            v-for="reading in readingsForStop(item.point.id)"
            :key="reading.id"
            class="reading-card"
            :class="readingCardClass(reading)"
            :data-testid="`reading-${reading.id}`"
          >
            <div class="reading-head">
              <strong>{{ reading.deviceRecordId }}</strong>
              <span class="accuracy-badge" :class="readingAccuracyClass(reading)">
                {{ reading.coordinateSource === 'manual' ? '手填坐标' : reading.accuracyMeters === null ? '精度缺失' : `实测 ±${reading.accuracyMeters}m` }}
              </span>
            </div>
            <p>{{ reading.plotId }} · {{ reading.siteName }}｜设备 {{ reading.deviceId }}</p>
            <p class="muted">
              采集 {{ formatTime(reading.capturedAt) }}｜回传 {{ formatTime(reading.receivedAt) }}｜
              {{ reading.deliveryStatus === 'pending-arrival' ? '迟到队列未回传' : '已回传' }}
            </p>
            <p v-if="reading.note" class="reading-note">{{ reading.note }}</p>
            <div class="reading-state">
              <span v-if="reading.adoptionState === 'adopted'" class="adopted-tag">✓ 本路线实际采用</span>
              <span v-else-if="reading.adoptionState === 'evidence-accepted'" class="evidence-tag">已核认为补充证据</span>
              <span v-else class="available-tag">来源保留</span>
              <button
                v-if="canUseReadingForOffset(reading) && item.stop.status !== 'completed' && reading.adoptionState !== 'adopted'"
                class="btn primary small"
                type="button"
                :data-testid="`adopt-reading-${reading.id}`"
                @click="adoptReading(item.stop.id, reading.id)"
              >
                采用该读数并办结
              </button>
              <button
                v-if="reading.coordinateSource === 'device-gps' && isQualifiedAccuracy(reading.accuracyMeters) && item.stop.status === 'started' && reading.adoptionState === 'available'"
                class="btn small"
                type="button"
                :data-testid="`ack-supplement-${reading.id}`"
                @click="ackSupplement(item.stop.id, reading.id)"
              >
                核认为补充证据
              </button>
            </div>
          </article>
        </div>

        <div class="closure-controls">
          <label class="reviewer-field">
            <span>接手 / 结案核认人</span>
            <input v-model="reviewer" data-testid="reviewer-input" placeholder="如：王敏" />
          </label>
          <button
            v-if="item.stop.status !== 'started' && item.stop.status !== 'completed'"
            class="btn"
            type="button"
            data-testid="desktop-start"
            @click="startStop(item.stop.id)"
          >
            模拟手机发出开始复测
          </button>
          <button
            v-if="item.stop.status === 'started'"
            class="btn ghost"
            type="button"
            data-testid="submit-field-reading"
            @click="completeFieldReading(item.stop.id)"
          >
            提交本次 ±6m 现场实测并办结
          </button>
        </div>
        <p class="hint">
          8 米读数若达标且属于同一地块/点位，可经接手记录后直接抵销 80 米待测；若先核认为补充证据，
          已开始的现场复测继续，办结后仍可在下方追溯两次来源与实际采用的一笔。
        </p>
      </article>

      <div class="trace-grid">
        <div>
          <h4>接手 / 核认记录</h4>
          <div class="table-scroll">
            <table class="trace-table" data-testid="handover-table">
              <thead>
                <tr><th>记录号</th><th>读数</th><th>类型</th><th>决定</th><th>接手人</th><th>时间</th><th>说明</th></tr>
              </thead>
              <tbody>
                <tr v-for="handover in trace.handovers" :key="handover.id" :data-testid="`handover-${handover.id}`">
                  <td>{{ handover.id }}</td>
                  <td>{{ readingById(handover.readingId)?.deviceRecordId ?? handover.readingId }}</td>
                  <td>{{ handover.kind === 'route-adoption' ? '路线采用' : '补充证据核认' }}</td>
                  <td>{{ handoverDecisionLabel(handover.decision) }}</td>
                  <td>{{ handover.acceptedBy }}</td>
                  <td>{{ formatTime(handover.acceptedAt) }}</td>
                  <td>{{ handover.note }}</td>
                </tr>
                <tr v-if="!trace.handovers.length">
                  <td colspan="7" class="empty-state">尚无接手记录；采用或核认读数后自动生成。</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h4>工作流事件与来源追溯</h4>
          <ol class="event-list" data-testid="event-list">
            <li v-for="event in trace.events" :key="event.id" :data-testid="`event-${event.id}`">
              <time>{{ formatTime(event.at) }}</time>
              <span>{{ event.message }}</span>
            </li>
          </ol>
          <div class="source-summary">
            <p>来源读数：{{ trace.readings.length }} 笔；实际采用：{{ trace.adoptedReading ? trace.adoptedReading.deviceRecordId : '未办结采用' }}</p>
            <p>补充证据：{{ trace.supplementReadings.map((reading) => reading.deviceRecordId).join('、') || '无' }}</p>
          </div>
        </div>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import {
  ACCURACY_LIMIT_METERS,
  DEMO_ROUTE_ID,
  accuracyClass,
  canUseReadingForOffset,
  evaluateStop,
  getRouteTrace,
  isQualifiedAccuracy,
  searchRetestPoints,
  type AccuracyFilter,
  type GpsRetestState,
  type HandoverDecision,
  type LocationReading,
  type RetestPoint,
} from '@/domain/gps-retest'
import { gpsRetestService } from '@/services/gps-retest-store'

const route = useRoute()
const router = useRouter()

const initialRouteId = typeof route.query.route === 'string' ? route.query.route : ''
const state = ref<GpsRetestState>(gpsRetestService.snapshot())
const selectedRouteId = ref(initialRouteId || state.value.routes[0]?.id || '')

const keyword = ref('')
const accuracyFilter = ref<AccuracyFilter>('')
const selectedPointIds = ref<string[]>([])
const routeName = ref('')
const agronomist = ref('林禾')
const assigneeInput = ref('陈岭')
const dispatcherInput = ref('王敏')
const reviewer = ref('王敏')
const busy = ref(false)
const message = ref('')
const error = ref('')

const candidates = computed(() => searchRetestPoints(state.value, keyword.value, accuracyFilter.value))
const routes = computed(() => [...state.value.routes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
const trace = computed(() =>
  selectedRouteId.value ? getRouteTrace(state.value, selectedRouteId.value) : null,
)

function refresh(): void {
  state.value = gpsRetestService.snapshot()
  if (!selectedRouteId.value && state.value.routes.length > 0) {
    selectedRouteId.value = state.value.routes[0].id
  }
}

function showResult(ok: boolean, successMessage: string, failureMessage: string): void {
  if (ok) {
    error.value = ''
    message.value = successMessage
  } else {
    message.value = ''
    error.value = failureMessage
  }
  refresh()
}

function togglePoint(pointId: string): void {
  const index = selectedPointIds.value.indexOf(pointId)
  if (index >= 0) selectedPointIds.value.splice(index, 1)
  else selectedPointIds.value.push(pointId)
}

function countByClass(filter: Exclude<AccuracyFilter, ''>): number {
  return state.value.points.filter((point) => accuracyClass(point) === filter).length
}

function pointFor(pointId: string): RetestPoint | undefined {
  return state.value.points.find((point) => point.id === pointId)
}

function stopsForRoute(routeId: string) {
  return state.value.stops
    .filter((stop) => stop.routeId === routeId)
    .sort((a, b) => a.sequence - b.sequence)
}

function taskForRoute(routeId: string) {
  const current = state.value.routes.find((item) => item.id === routeId)
  return state.value.tasks.find((task) => task.id === current?.taskId) ?? null
}

function readingsForStop(pointId: string): LocationReading[] {
  return state.value.readings
    .filter((reading) => reading.pointId === pointId)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
}

function readingById(readingId: string): LocationReading | undefined {
  return state.value.readings.find((reading) => reading.id === readingId)
}

function evaluationFor(stopId: string) {
  if (!trace.value) return null
  return evaluateStop(state.value, trace.value.route.id, stopId)
}

function sameNameWarning(point: RetestPoint): string {
  return state.value.points
    .filter(
      (item) =>
        item.siteName === point.siteName &&
        item.plotId !== point.plotId,
    )
    .map((item) => `${item.plotId} ${item.plotName}`)
    .join('、')
}

async function selectRoute(routeId: string): Promise<void> {
  selectedRouteId.value = routeId
  await router.replace({ name: 'gps-retest', query: { ...route.query, route: routeId } }).catch(() => undefined)
  refresh()
}

function createRoute(): void {
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const result = gpsRetestService.createRoute({
      pointIds: selectedPointIds.value,
      name: routeName.value,
      agronomist: agronomist.value,
    })
    if (!result.ok) {
      error.value = result.message
      return
    }
    message.value = result.message
    refresh()
    if (result.data?.route.id) selectedRouteId.value = result.data.route.id
    if (!result.data?.duplicated) selectedPointIds.value = []
    routeName.value = ''
  } finally {
    busy.value = false
  }
}

function dispatchRoute(routeId: string): void {
  const result = gpsRetestService.dispatchRoute({
    routeId,
    assignee: assigneeInput.value,
    dispatcher: dispatcherInput.value,
  })
  showResult(result.ok, result.message, result.message)
  if (result.ok) selectedRouteId.value = routeId
}

function startStop(stopId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.startStop(trace.value.route.id, stopId, '陈岭', new Date().toISOString())
  showResult(result.ok, result.message, result.message)
}

function adoptReading(stopId: string, readingId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.adoptReading({
    routeId: trace.value.route.id,
    stopId,
    readingId,
    acceptedBy: reviewer.value,
  })
  showResult(result.ok, result.message, result.message)
}

function ackSupplement(stopId: string, readingId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.acknowledgeSupplement({
    routeId: trace.value.route.id,
    stopId,
    readingId,
    acceptedBy: reviewer.value,
  })
  showResult(result.ok, result.message, result.message)
}

function completeFieldReading(stopId: string): void {
  if (!trace.value) return
  const result = gpsRetestService.completeWithFieldReading({
    routeId: trace.value.route.id,
    stopId,
    accuracyMeters: 6,
    deviceId: 'PHONE-FIELD-07',
    deviceRecordId: `DEV-FIELD-UI-${Date.now()}`,
    acceptedBy: reviewer.value,
    actor: reviewer.value,
  })
  showResult(result.ok, result.message, result.message)
}

function resetDemo(): void {
  state.value = gpsRetestService.resetDemo()
  selectedRouteId.value = DEMO_ROUTE_ID
  keyword.value = '北口'
  accuracyFilter.value = 'poor'
  selectedPointIds.value = []
  message.value = '已恢复北口剧本：B01 北口 80 米路线已派发，陈岭已到点，8 米读数在迟到队列。'
  error.value = ''
  void router.replace({ name: 'gps-retest', query: { route: DEMO_ROUTE_ID } }).catch(() => undefined)
}

function resetCandidates(): void {
  state.value = gpsRetestService.resetCandidates()
  selectedRouteId.value = ''
  keyword.value = ''
  accuracyFilter.value = ''
  selectedPointIds.value = []
  message.value = '已清空路线、任务和接手记录，保留全部标点与来源读数。'
  error.value = ''
  void router.replace({ name: 'gps-retest' }).catch(() => undefined)
}

function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function routeStatusLabel(status: string): string {
  return {
    draft: '待派发',
    dispatched: '已派发',
    in_progress: '复测中',
    completed: '已办结',
    cancelled: '已取消',
  }[status] ?? status
}

function taskStatusLabel(status: string): string {
  return {
    pending: '待领用',
    claimed: '已领用',
    in_progress: '现场复测中',
    completed: '已完成',
    cancelled: '已取消',
  }[status] ?? status
}

function stopStatusLabel(status: string): string {
  return {
    pending: '待到场',
    arrived: '已到点',
    started: '已开始',
    completed: '已办结',
  }[status] ?? status
}

function handoverDecisionLabel(decision: HandoverDecision): string {
  return {
    'offset-and-close': '达标抵销并办结',
    'supplement-only': '仅核认为补充证据',
    'field-retest-adoption': '采用现场实测办结',
  }[decision]
}

function accuracyLabel(point: RetestPoint): string {
  const cls = accuracyClass(point)
  if (cls === 'missing') {
    return point.coordinateSource === 'manual' ? '手填坐标 · 无实测精度' : '设备记录 · 精度缺失'
  }
  if (cls === 'poor') return `精度差 · ±${point.accuracyMeters}m（阈值 ${ACCURACY_LIMIT_METERS}m）`
  return `精度达标 · ±${point.accuracyMeters}m`
}

function badgeClass(point: RetestPoint): string {
  return `accuracy-${accuracyClass(point)}`
}

function readingAccuracyClass(reading: LocationReading): string {
  if (reading.coordinateSource === 'manual') return 'accuracy-missing'
  if (reading.accuracyMeters === null) return 'accuracy-missing'
  return reading.accuracyMeters <= ACCURACY_LIMIT_METERS ? 'accuracy-qualified' : 'accuracy-poor'
}

function readingCardClass(reading: LocationReading): Record<string, boolean> {
  return {
    'is-adopted': reading.adoptionState === 'adopted',
    'is-evidence': reading.adoptionState === 'evidence-accepted',
    'is-pending': reading.deliveryStatus === 'pending-arrival',
    'is-poor': reading.accuracyMeters != null && reading.accuracyMeters > ACCURACY_LIMIT_METERS,
  }
}

function recommendationLabel(value: string): string {
  return {
    'offset-close': '达标读数可直接抵销待测并办结',
    'supplement-confirmation': '存在迟到冲突，可采用达标笔办结，或先核认为补充证据',
    'collect-new-reading': '需要提交新的达标现场实测',
  }[value] ?? value
}
</script>

<style scoped>
.retest-page { display: flex; flex-direction: column; gap: 16px; }
.retest-header { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; flex-wrap: wrap; }
.retest-title { max-width: 820px; }
.eyebrow { margin: 0 0 4px; color: #47705f; font-size: 12px; font-weight: 700; letter-spacing: .08em; }
.retest-header h2 { margin: 0 0 6px; font-size: clamp(24px, 3vw, 34px); }
.page-desc { margin: 0; color: #50665e; font-size: 13px; line-height: 1.7; }
.header-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.notice { border-radius: 10px; padding: 11px 14px; font-size: 13px; border: 1px solid; }
.notice.success { background: #e9f6ef; border-color: #a7d8bd; color: #176144; }
.notice.error { background: #fdeceb; border-color: #f0b4ae; color: #9f2b22; }
.panel { background: #fff; border: 1px solid #cfdbd5; border-radius: 14px; padding: 18px; box-shadow: 0 8px 24px rgba(23, 60, 50, .05); }
.panel h3 { margin: 0; font-size: 18px; }
.panel-title-row { display: flex; justify-content: space-between; gap: 12px; align-items: center; margin-bottom: 14px; flex-wrap: wrap; }
.muted { color: #60756d; font-size: 12px; }
.retest-filters { display: grid; grid-template-columns: minmax(220px, 1.4fr) auto auto; gap: 10px; align-items: center; margin-bottom: 14px; }
.search-input, .create-route-row input, .dispatch-row input, .reviewer-field input {
  width: 100%; border: 1px solid #9eafa4; border-radius: 8px; padding: 9px 11px; font: inherit; background: #fff;
}
.chip-group { display: flex; gap: 6px; flex-wrap: wrap; }
.chip { border: 1px solid #cfdbd5; background: #f6f9f7; color: #315044; border-radius: 999px; padding: 7px 12px; min-height: 36px; font-size: 12px; }
.chip.active { background: #175849; border-color: #175849; color: #fff; font-weight: 700; }
.chip.poor.active { background: #b42318; border-color: #b42318; }
.chip.missing.active { background: #9a6700; border-color: #9a6700; }
.chip.qualified.active { background: #176144; border-color: #176144; }
.candidate-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.candidate-card { display: flex; gap: 10px; border: 1px solid #d7e1dc; border-radius: 12px; padding: 12px; cursor: pointer; background: #fbfdfc; transition: border-color .15s, box-shadow .15s, transform .15s; }
.candidate-card:hover { border-color: #7fa594; box-shadow: 0 6px 18px rgba(23, 60, 50, .08); }
.candidate-card.selected { border-color: #175849; box-shadow: 0 0 0 2px rgba(23, 88, 73, .16); background: #f2f8f4; }
.candidate-card input { margin-top: 4px; width: 18px; height: 18px; accent-color: #175849; }
.candidate-body { min-width: 0; }
.candidate-heading { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.candidate-heading strong { font-size: 17px; }
.candidate-heading span { color: #50665e; font-size: 12px; }
.candidate-name { margin: 5px 0 7px; font-size: 13px; font-weight: 600; }
.meta-line { display: flex; flex-wrap: wrap; gap: 6px 10px; color: #60756d; font-size: 11px; margin-bottom: 8px; }
.accuracy-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; }
.accuracy-poor { background: #fee4e2; color: #b42318; }
.accuracy-missing { background: #fef0c7; color: #8a5a00; }
.accuracy-qualified { background: #dcfae6; color: #176144; }
.same-name-warning { margin: 8px 0 0; color: #9a6700; font-size: 11px; line-height: 1.5; }
.empty-state { grid-column: 1 / -1; padding: 24px; text-align: center; color: #60756d; border: 1px dashed #b9c8c1; border-radius: 10px; }
.create-route-row { display: grid; grid-template-columns: minmax(220px, 1.5fr) minmax(140px, .5fr) auto; gap: 10px; margin-top: 14px; }
.route-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 12px; margin-top: 12px; }
.route-card { border: 1px solid #d7e1dc; border-radius: 12px; padding: 14px; background: #fbfdfc; }
.route-card.active { border-color: #175849; box-shadow: 0 0 0 2px rgba(23, 88, 73, .13); }
.route-card-head { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
.route-code { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.route-card p { margin: 8px 0; font-size: 13px; }
.status-pill { display: inline-flex; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; background: #e9eef0; color: #475467; }
.status-pill[data-status='draft'] { background: #eef2f7; color: #475467; }
.status-pill[data-status='dispatched'] { background: #e0edff; color: #1849a9; }
.status-pill[data-status='in_progress'], .status-pill[data-status='started'] { background: #dcfae6; color: #067647; }
.status-pill[data-status='completed'] { background: #d1fadf; color: #027a48; }
.status-pill[data-status='arrived'] { background: #fef0c7; color: #9a6700; }
.status-pill[data-status='pending'] { background: #f2f4f7; color: #667085; }
.stop-chips { list-style: none; padding: 0; margin: 8px 0; display: flex; flex-direction: column; gap: 5px; }
.stop-chips li { display: flex; justify-content: space-between; gap: 8px; background: #f1f6f3; border-radius: 7px; padding: 6px 9px; font-size: 12px; }
.stop-chips em { font-style: normal; color: #47705f; font-weight: 700; }
.dispatch-row { display: grid; grid-template-columns: 1fr 1fr auto; gap: 8px; margin-top: 10px; }
.task-line, .resolution-line { margin-top: 9px; font-size: 12px; color: #475467; background: #f6f9f7; border-radius: 8px; padding: 8px 10px; }
.resolution-line { color: #176144; background: #e9f6ef; }
.detail-panel { margin-top: 2px; }
.route-summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-bottom: 16px; }
.route-summary-grid div { background: #f6f9f7; border-radius: 10px; padding: 10px 12px; display: grid; gap: 4px; }
.route-summary-grid span { color: #60756d; font-size: 11px; }
.route-summary-grid strong { font-size: 13px; overflow-wrap: anywhere; }
.stop-detail { border-top: 1px solid #d7e1dc; padding: 16px 0; }
.stop-head { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.stop-head h4 { margin: 0; font-size: 16px; }
.evaluation-box { border-left: 4px solid #d4a017; background: #fffaf0; border-radius: 0 10px 10px 0; padding: 10px 12px; margin: 10px 0; }
.evaluation-box p { margin: 4px 0; font-size: 12px; line-height: 1.6; }
.blocker { color: #b42318; }
.warning { color: #9a6700; }
.recommend { color: #315044; }
.reading-timeline { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; margin: 12px 0; }
.reading-card { border: 1px solid #d7e1dc; border-radius: 11px; padding: 12px; background: #fbfdfc; }
.reading-card.is-poor { border-color: #f0b4ae; background: #fff8f7; }
.reading-card.is-pending { border-style: dashed; border-color: #d4a017; background: #fffdf5; }
.reading-card.is-evidence { border-color: #e6c96a; background: #fffdf2; }
.reading-card.is-adopted { border-color: #7fc99a; background: #f1fbf5; box-shadow: inset 3px 0 0 #176144; }
.reading-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.reading-head strong { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; overflow-wrap: anywhere; }
.reading-card p { margin: 6px 0; font-size: 12px; line-height: 1.55; }
.reading-note { color: #475467; }
.reading-state { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.adopted-tag, .evidence-tag, .available-tag { border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; }
.adopted-tag { background: #d1fadf; color: #027a48; }
.evidence-tag { background: #fef0c7; color: #9a6700; }
.available-tag { background: #eef2f7; color: #475467; }
.btn.small { min-height: 34px; padding: 5px 10px; font-size: 12px; }
.closure-controls { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; margin-top: 12px; }
.reviewer-field { display: grid; gap: 4px; min-width: 180px; flex: 1; max-width: 260px; }
.reviewer-field span { font-size: 12px; color: #60756d; }
.hint { margin: 10px 0 0; color: #60756d; font-size: 12px; line-height: 1.7; }
.trace-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(260px, .75fr); gap: 18px; margin-top: 18px; }
.trace-grid h4 { margin: 0 0 10px; font-size: 15px; }
.trace-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.trace-table th, .trace-table td { border-bottom: 1px solid #d7e1dc; padding: 8px; text-align: left; vertical-align: top; }
.trace-table th { background: #e6ede7; color: #344e40; white-space: nowrap; }
.event-list { list-style: none; margin: 0; padding: 0; max-height: 360px; overflow: auto; display: flex; flex-direction: column; gap: 8px; }
.event-list li { display: grid; grid-template-columns: 145px 1fr; gap: 8px; border-left: 3px solid #708c70; background: #f6f9f7; border-radius: 0 8px 8px 0; padding: 8px 10px; font-size: 12px; line-height: 1.55; }
.event-list time { color: #60756d; font-family: ui-monospace, monospace; font-size: 11px; }
.source-summary { margin-top: 12px; padding: 10px; background: #eef4f0; border-radius: 9px; font-size: 12px; }
.source-summary p { margin: 4px 0; }
@media (max-width: 900px) {
  .retest-filters { grid-template-columns: 1fr; }
  .create-route-row { grid-template-columns: 1fr; }
  .dispatch-row { grid-template-columns: 1fr; }
  .trace-grid { grid-template-columns: 1fr; }
  .retest-header .header-actions { width: 100%; }
  .header-actions .btn { flex: 1; }
}
</style>

/**
 * GPS 复测页面冒烟测试：验证手机筛选、开始迟到回传、桌面结案按钮链路可渲染并执行。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'

import GpsRetestView from '@/views/GpsRetestView.vue'
import MobileGpsRetestView from '@/views/MobileGpsRetestView.vue'
import { DEMO_ROUTE_ID, LATE_8_READING_ID } from '@/domain/gps-retest'
import { gpsRetestService } from '@/services/gps-retest-store'

function createTestRouter(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div>home</div>' } },
      { path: '/gps-retest', component: GpsRetestView },
      { path: '/m/gps-retest', component: MobileGpsRetestView },
    ],
  })
  return router.push(path).then(() => router.isReady()).then(() => router)
}

beforeEach(() => {
  window.localStorage.clear()
  gpsRetestService.resetDemo()
})

describe('GPS 复测 Vue 页面', () => {
  it('手机页默认筛出北口 80 米，并可开始复测接收迟到 8 米', async () => {
    const router = await createTestRouter('/m/gps-retest')
    const wrapper = mount(MobileGpsRetestView, { global: { plugins: [router] } })

    expect(wrapper.find('[data-testid="mobile-candidate-PNT-B01-BEIKOU-80"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="mobile-candidate-PNT-A01-BEIKOU-MANUAL"]').exists()).toBe(false)

    await wrapper.find('[data-testid="mobile-start"]').trigger('click')

    expect(wrapper.find('[data-testid="mobile-late-reading"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('±8 米')
    expect(wrapper.find('[data-testid="mobile-go-dispatch"]').attributes('href')).toContain(DEMO_ROUTE_ID)
  })

  it('工作台可从迟到 8 米读数执行采用办结并显示接手记录', async () => {
    const router = await createTestRouter(`/gps-retest?route=${DEMO_ROUTE_ID}`)
    const wrapper = mount(GpsRetestView, { global: { plugins: [router] } })

    expect(wrapper.find(`[data-testid="route-detail-${DEMO_ROUTE_ID}"]`).exists()).toBe(true)
    await wrapper.find('[data-testid="desktop-start"]').trigger('click')

    const adoptButton = wrapper.find(`[data-testid="adopt-reading-${LATE_8_READING_ID}"]`)
    expect(adoptButton.exists()).toBe(true)
    await adoptButton.trigger('click')

    expect(wrapper.find('[data-testid="workflow-message"]').text()).toContain('办结')
    expect(wrapper.text()).toContain('实际采用')
    expect(wrapper.find('[data-testid="handover-table"]').text()).toContain('王敏')
    expect(wrapper.find(`[data-testid="handover-${wrapper.findAll('[data-testid^="handover-HO-"]')[0]?.attributes('data-testid')?.replace('handover-', '')}"]`).exists()).toBe(true)
  })
})

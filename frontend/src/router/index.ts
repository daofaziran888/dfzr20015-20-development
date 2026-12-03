import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import GpsRetestView from '@/views/GpsRetestView.vue'
import MobileGpsRetestView from '@/views/MobileGpsRetestView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/gps-retest', name: 'gps-retest', component: GpsRetestView },
    {
      path: '/m/gps-retest',
      name: 'gps-retest-mobile',
      component: MobileGpsRetestView,
      meta: { mobile: true },
    },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router

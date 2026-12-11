import { defineStore } from 'pinia'
import type { CategoryResource } from '~/types'

export const useNavigationStore = defineStore('navigation', () => {
  const isCategoryMenuOpen = ref(false)
  const isSearchOpen = ref(false)
  const isMobileDrawerOpen = ref(false)
  const activeRootCategory = ref<string | null>(null)
  const categories = ref<CategoryResource[]>([])

  const categoriesCount = computed(() => categories.value.length)

  const setCategories = (items: CategoryResource[]) => {
    categories.value = Array.isArray(items) ? items : []
  }

  const setActiveRootCategory = (slug: string | null) => {
    activeRootCategory.value = slug
  }

  const toggleCategoryMenu = () => {
    isCategoryMenuOpen.value = !isCategoryMenuOpen.value
    if (isCategoryMenuOpen.value) {
      isSearchOpen.value = false
      isMobileDrawerOpen.value = false
    }
  }

  const closeCategoryMenu = () => {
    isCategoryMenuOpen.value = false
  }

  const openSearch = () => {
    isSearchOpen.value = true
    isCategoryMenuOpen.value = false
    isMobileDrawerOpen.value = false
  }

  const toggleSearch = () => {
    isSearchOpen.value = !isSearchOpen.value
    if (isSearchOpen.value) {
      isCategoryMenuOpen.value = false
      isMobileDrawerOpen.value = false
    }
  }

  const closeSearch = () => {
    isSearchOpen.value = false
  }

  const toggleMobileDrawer = () => {
    isMobileDrawerOpen.value = !isMobileDrawerOpen.value
    if (isMobileDrawerOpen.value) {
      isSearchOpen.value = false
      isCategoryMenuOpen.value = false
    }
  }

  const closeMobileDrawer = () => {
    isMobileDrawerOpen.value = false
  }

  const closeAllOverlays = () => {
    isCategoryMenuOpen.value = false
    isSearchOpen.value = false
    isMobileDrawerOpen.value = false
  }

  return {
    isCategoryMenuOpen,
    isSearchOpen,
    isMobileDrawerOpen,
    activeRootCategory,
    categories,
    categoriesCount,
    setCategories,
    setActiveRootCategory,
    toggleCategoryMenu,
    closeCategoryMenu,
    openSearch,
    toggleSearch,
    closeSearch,
    toggleMobileDrawer,
    closeMobileDrawer,
    closeAllOverlays,
  }
})

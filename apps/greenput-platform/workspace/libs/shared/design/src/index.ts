/**
 * `@greenput/shared/design` — the one visual language behind app.greenput.com,
 * greenput.com and every `<slug>.greenput.com` contractor micro-site.
 *
 * Rationale and usage: `duganlabs-survey/greenput-visual-language.md`.
 */

export { platformName, platformMark } from './brand.generated.js';
export { faviconLinks } from './favicon.generated.js';
export { greenputFavicon } from './favicon.js';
export { platformEntry } from './platform-entry.js';

export {
  GP_BRAND_INK,
  GP_BRAND_LEAF,
  GP_FONT_HREF,
  GP_FONT_STACK,
  GP_FONT_HEAD_HTML,
  GP_TOKENS_CSS,
  GP_BASE_CSS,
} from './tokens.js';

export {
  greenputMark,
  platformSymbol,
  initialsFor,
  HOUSE_LINE_SVG,
  BOLT_SVG,
  type MarkOptions,
} from './mark.js';

export {
  GP_MARK_PALETTE,
  GP_MARK_RESERVED_HEXES,
  GP_MARK_SHAPES,
  GP_MARK_TREATMENTS,
  generatedIdentityFor,
  generatedMarkSvg,
  markTreatmentSvg,
  type GpBusinessRef,
  type GpGeneratedIdentity,
  type GpMarkOrientation,
  type GpMarkShape,
  type GpMarkSvgOptions,
  type GpMarkTreatment,
  type GpMarkVariant,
} from './brand-identity.js';

export {
  GP_BRAND_ASSET_REVISION,
  GP_GENERIC_SHARE_IMAGE,
  GP_MARK_ASSET_SIZE,
  GP_SHARE_CARD_SIZE,
  SHARE_CARD_FACT_KEYS,
  brandAssetUrls,
  brandAssetVersion,
  normaliseBrandOrigin,
  shareCardFactsFor,
  tenantHostFor,
  type BrandAssetUrls,
  type GpBrandAssetSource,
  type ShareCardFacts,
} from './brand-assets.js';

export {
  GP_ICONS,
  type GpIconName,
  GP_ICON_MENU,
  GP_ICON_BACK,
  GP_ICON_VIDEO,
  GP_ICON_SEND,
  GP_ICON_ALERT,
  GP_ICON_CLOSE,
  GP_ICON_PLUS,
  GP_ICON_CHEVRON_LEFT,
  GP_ICON_CHEVRON_RIGHT,
  GP_ICON_SEARCH,
  GP_ICON_PHONE,
  GP_ICON_MAIL,
  GP_ICON_CHECK,
  GP_ICON_SHIELD,
  GP_ICON_CLOCK,
  GP_ICON_PIN,
  GP_ICON_STAR,
} from './icons.js';

export { minifyCss, stylesheetVersion } from './css.js';

export {
  PLATFORM_COMPONENTS_CSS,
  PLATFORM_TOKENS_CSS,
} from './platform-sheet.js';

export {
  GP_PLATFORM_ACCENT_CSS,
  GP_PLATFORM_CSS,
  GP_PLATFORM_ROOT_ATTR,
  GP_PLAT_MUTED_DARK,
  GP_PLAT_TINT,
  GP_PLAT_TINT_CONTRAST,
  GP_PLAT_TINT_TEXT,
  GP_PLAT_TINT_TEXT_DARK,
  renderBnButton,
  workspaceBrandCss,
  type BnButtonOptions,
} from './platform.js';
export { initPlatform } from './platform-browser.js';

export {
  contrastRatio,
  parseCustomProperties,
  parseFirstCustomProperties,
  relativeLuminance,
  resolveColor,
} from './contrast.js';

export {
  SURFACE_CSS,
  renderFaqList,
  renderFloatingTabs,
  renderInfoCard,
  renderInsetRow,
  renderMetric,
  renderPageHero,
  renderPlanCards,
} from './surface/surface.js';

export {
  attrsSuffix,
  initTabs,
  nextId,
  renderAccordion,
  renderAlert,
  renderBadge,
  renderButton,
  renderCheckbox,
  renderDialog,
  renderInput,
  renderProgress,
  renderRadioGroup,
  renderTable,
  renderTabs,
  resetIds,
  type AccordionItem,
  type InitTabsOptions,
  type RenderAccordionOptions,
  type RenderAlertOptions,
  type RenderBadgeOptions,
  type RenderButtonOptions,
  type RenderCheckboxOptions,
  type RenderDialogOptions,
  type RenderInputOptions,
  type RenderProgressOptions,
  type RenderRadioGroupOptions,
  type RenderTableOptions,
  type RenderTabsOptions,
  type TabItem,
  type TableColumn,
  type TabsHandle,
} from './bn-components.js';

export {
  hydrateCalendarEvents,
  initCalendarDragDrop,
  initPipelineDragDrop,
  renderCalendar,
  renderPipeline,
  renderPipelineBlock,
  type CalendarDropEvent,
  type CalendarEvent,
  type PipelineBlockOptions,
  type PipelineCard,
  type PipelineCardMoveEvent,
  type PipelineColumn,
  type RenderCalendarOptions,
  type RenderPipelineOptions,
} from './bn-calendar-pipeline.js';

export { BN_ENTRY_CSS } from './bn-entry.js';
export { BN_EDITOR_CSS } from './bn-editor.js';

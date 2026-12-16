import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community';
import { derived, rgbTriplet, shadows, tokens } from '../app/theme.js';

ModuleRegistry.registerModules([AllCommunityModule]);

const headerRule = `rgba(${rgbTriplet(tokens.ui.bg)}, 0.18)`;
/**
 * What floats over the grid (a column's menu and filter, their fields and lists) stands on the
 * card and takes the app's own shadows, as a menu or a popover of the app does (decision 0036).
 * Left to the grid, a menu is a grey mixed from the page and the text, its fields are the page
 * colour, a placeholder is under 3:1 and the shadow is black.
 */
export const floating = {
  menuBackgroundColor: tokens.ui.card,
  inputBackgroundColor: tokens.ui.card,
  inputPlaceholderTextColor: tokens.ui.muted,
  pickerButtonBackgroundColor: tokens.ui.card,
  pickerListBackgroundColor: tokens.ui.card,
  popupShadow: shadows.overlay,
  cardShadow: shadows.raised,
} as const;
function quartz(rowHeight: number) {
  return themeQuartz.withParams({
    accentColor: tokens.brand.accent,
    backgroundColor: tokens.ui.bg,
    foregroundColor: tokens.ui.text,
    borderColor: tokens.ui.border,
    browserColorScheme: 'light',
    wrapperBorder: true,
    wrapperBorderRadius: 8,
    borderRadius: 4,
    headerBackgroundColor: tokens.brand.primary,
    headerTextColor: tokens.ui.bg,
    headerFontSize: 12,
    headerFontWeight: 600,
    headerHeight: 36,
    headerColumnBorder: { color: headerRule },
    headerColumnResizeHandleColor: `rgba(${rgbTriplet(tokens.ui.bg)}, 0.55)`,
    rowHeight,
    rowBorder: { color: derived.hairline },
    columnBorder: false,
    pinnedColumnBorder: { color: tokens.ui.border },
    oddRowBackgroundColor: tokens.ui.bg,
    rowHoverColor: derived.primaryTint4,
    selectedRowBackgroundColor: derived.primaryTint8,
    cellHorizontalPadding: 12,
    fontFamily: 'inherit',
    fontSize: 13,
    spacing: 6,
    iconSize: 14,
    focusShadow: `inset 0 0 0 2px ${tokens.brand.accent}`,
    ...floating,
  });
}
/** The two row densities every grid offers; colours come only from brand tokens. */
export const gridThemes = { comfortable: quartz(36), compact: quartz(30) };

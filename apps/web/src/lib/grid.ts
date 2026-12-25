import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community';
import { inRem } from './units.js';

ModuleRegistry.registerModules([AllCommunityModule]);

/**
 * The grid in the app's quiet table look (docs/06 section 2): an unfilled header in muted ink over
 * a stronger rule, no rules between columns and no frame, and a table's room at the sides of each
 * cell. Its colours are the variables of the look a person chose (app/theme.ts), so the grid
 * changes with the page around it.
 */
function quartz(rowHeight: number) {
  return themeQuartz.withParams({
    accentColor: 'var(--pb-brand-accent)',
    backgroundColor: 'var(--pb-ground)',
    foregroundColor: 'var(--pb-text)',
    borderColor: 'var(--pb-border)',
    browserColorScheme: 'inherit',
    wrapperBorder: false,
    wrapperBorderRadius: 0,
    borderRadius: 4,
    headerBackgroundColor: 'var(--pb-ground)',
    headerTextColor: 'var(--pb-muted-strong)',
    headerFontSize: inRem(12),
    headerFontWeight: 600,
    headerHeight: inRem(36),
    headerColumnBorder: false,
    headerColumnResizeHandleColor: 'var(--pb-border)',
    headerRowBorder: { color: 'var(--pb-border-strong)' },
    rowHeight: inRem(rowHeight),
    rowBorder: { color: 'var(--pb-hairline)' },
    columnBorder: false,
    pinnedColumnBorder: { color: 'var(--pb-hairline)' },
    oddRowBackgroundColor: 'var(--pb-ground)',
    rowHoverColor: 'var(--pb-primary-tint-4)',
    selectedRowBackgroundColor: 'var(--pb-primary-tint-8)',
    cellHorizontalPadding: inRem(8),
    fontFamily: 'inherit',
    fontSize: inRem(13),
    spacing: inRem(6),
    iconSize: inRem(14),
    focusShadow: 'inset 0 0 0 2px var(--pb-brand-accent)',
    // The words over a cell, which are all that floats over the grid, take the app's own shadow.
    popupShadow: 'var(--pb-shadow-overlay)',
  });
}
/** The two row densities every grid offers. */
export const gridThemes = { roomy: quartz(40), compact: quartz(30) };

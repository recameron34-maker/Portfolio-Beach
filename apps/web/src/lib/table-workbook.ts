/*
 * What writes a workbook, loaded when somebody asks for a file and not before: a page that offers
 * one names it here, by `import()`, and so the writer stays out of what every page loads.
 */
export { aboutSheet, tableWorkbook } from '@pb/report-engine';

# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),  
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
### Deprecated
- deprecate `setId()` on `PriceScaleApiRef`. It will be removed from the public ref type in the next major version, use the `id` prop of `PriceScale` instead

### Fixed
- keep `PriceScale.options` on a custom (overlay) price scale when its last series is removed and added again, recreated with a new `key`, or moved to another price scale and back. Changing `options` while the price scale does not exist no longer throws in the development build of `lightweight-charts`

## [2.10.0] - 2027-01-01
### Deprecated
- deprecate `init()` and `clear()` on all API refs. They will be removed from the public ref types in the next major version, change the component `key` to recreate a chart or series. The `_`-prefixed ref fields are now marked as internal

### Fixed
- remove the default `aria-hidden` from the chart wrapper div so the TradingView attribution link is available to assistive technology, and mark the chart layout table as presentational
- apply `TimeScale.visibleRange` and `TimeScale.visibleLogicalRange` once the chart has data and a non-zero width, for example when a hidden tab is opened, instead of showing a wrong range or throwing

## [2.9.2] - 2026-12-29
### Fixed
- create price lines, series and time scales with the latest props when they change before the parent series or pane is ready
- avoid re-applying chart, series, time scale and price scale options on unrelated renders when `options` is omitted, and document memoizing options

## [2.9.1] - 2026-12-26
### Changed
- document `CustomChart.horzScaleBehavior` and `CustomSeries.plugin` as constructor-only props. Changing them after the first render has no effect, change the component `key` to recreate the chart or series
- document that a new `plugin` object or `render` function recreates pane and series primitives

## [2.9.0] - 2026-12-25
### Changed
- remove `ref` from the TypeScript type for `containerProps`. Pass the wrapper div ref through `containerRef`
- when a `containerRef` callback returns a cleanup function, call that function on detach instead of calling the ref with `null`, also on React 18

### Fixed
- keep `PriceScale.api()` bound to its current pane after a pane above is removed, even when the component does not re-render
- initialize all chart types when an object or callback ref is passed through `containerProps` at runtime
- create the chart in the new wrapper div when `containerProps.key` changes

## [2.8.1] - 2026-11-27
### Fixed
- apply `Markers.options` updates regardless of `reactive` without replacing marker data
- initialize `Markers` with the latest markers and options when the series becomes ready
- require `CustomSeries.plugin` in TypeScript to match the runtime requirement and correct its documentation example

## [2.8.0] - 2026-11-16
### Changed
- reactive series updates detect changes by object reference again. Use immutable `data` items or enable `alwaysReplaceData` for in-place edits

### Fixed
- use `series.update()` again when reactive `data` appends or replaces the last bar
- compare times using the chart's horizontal scale key to support custom scales and mixed date strings and `BusinessDay` values
- pass a copy of the last point to `series.update()` to preserve the caller's data and support frozen arrays. Fall back to `setData()` for points that cannot be copied with object spread
- initialize each series with the latest `data` and avoid a duplicate `setData()` call on mount

## [2.7.0] - 2026-11-09
### Fixed
- apply `PriceScale` options to the pane it is rendered in instead of always the first pane
- support custom overlay price scale ids in `PriceScale` by waiting for the parent series before applying options
- keep `PriceScale` options in sync when a pane above is removed, when a nested overlay `id` changes, and when `id` changes after `options`

## [2.6.1] - 2026-10-31
### Changed
- require Lightweight Charts `>=5.0.8 <6` to match the native pane APIs used by the wrapper

### Fixed
- remove charts after child layout cleanup to prevent disposed-canvas errors when unmounting markers, watermarks, and pane primitives

## [2.6.0] - 2026-08-05
### Changed
- remove chart `onInit` in favor of chart API refs on `Chart`, `OptionsChart`, `YieldCurveChart`, and `CustomChart`, and add `containerRef` for accessing the wrapper div element
### Fixed
- fall back to `setData()` when reactive series data changes beyond a last-bar replace or pure append

## [2.5.0] - 2026-06-24
### Fixed
- reinitialize pane and series primitives when their `render` callback or `plugin` instance changes

## [2.4.0] - 2026-06-17
### Changed
- widen the npm peer dependency range to support React and React DOM `>=18.2 <20`
### Fixed
- apply `PriceLine` price updates when the new price is `0`
- recreate image watermarks when `src` changes, and only apply mutable watermark options on updates

## [2.3.0] - 2026-06-07
### Added
- add `PanePrimitive` for declarative pane-wide Lightweight Charts plugins
### Fixed
- hide chart layout tables from the accessibility tree by default

## [2.2.0] - 2026-06-06
### Fixed
- avoid duplicate initial `TimeScale` event subscriptions by subscribing and unsubscribing handlers in the reactive effects only

## [2.1.0] - 2026-05-20
### Changed
- extend wrapper-exposed upstream types for the `lightweight-charts` `v5.0.9` additions: chart and time scale options now include `rightOffsetPixels`, marker options include `autoScale`, series price format options include `base`, and chart/series refs expose the updated `takeScreenshot()`, `pop()`, and `lastValueData()` APIs

## [2.0.0] - 2026-05-01
### Added
- New chart types: `YieldCurveChart`, `OptionsChart`, `CustomChart` components
### Changed
- Generalize public chart-related types and refs to support non-time horizontal scales across `TimeScale`, `Pane`, series, markers, watermarks, and series primitives
### Fixed
- Wire the chart `onDblClick` prop through the React wrapper so double-click handlers fire correctly
- Fix forwarded function refs on `Chart` so they receive the container element correctly

## [1.4.1] - 2026-03-26
### Added
- Series markers `options` prop to control markers options which reflects [new api](https://tradingview.github.io/lightweight-charts/docs/next/api/interfaces/SeriesMarkersOptions)
### Changed
- Refactor series components to use a shared generic forward-ref helper type and reduce duplicated type declarations
- Expand `TimeScaleProps` JSDoc with clearer purpose and event handler usage details
### Fixed
- Pane unmount crash by clearing series during cleanup

## [1.4.0] - 2025-10-02
### Changed
- let `lightweight-charts` handle data mutation internally, instead of cloning data on every update
- fix `TimeScale` prop `visibleRange` error "Value is null" when series are inside `Pane`

## [1.3.0] - 2025-07-31
### Added
- add `alwaysReplaceData` prop to all series components to control data update behavior
### Changed
- use `series.update()` under the hood when possible for performance inside `Series` component

## [1.2.0] - 2025-07-23
### Added
- add `seriesOrder` prop to all series components to control series rendering order

## [1.1.1] - 2025-07-23
### Added
- add jsdoc comments to all public types

## [1.1.0] - 2025-07-23
### Added
- add jsdoc comments to all components

## [1.0.1] - 2025-07-06
### Changed
- add readme usage example

## [1.0.0] - 2025-06-30
### Added
- add standalone version of the library
- add `Pane` component

## [0.4.1] - 2025-06-06
### Changed
- migrate to `classic` jsx transform from `react-jsx`

## [0.4.0] - 2025-06-03
### Added
- add `SeriesPrimitive` component
### Changed
- custom `SeriesType` is replaced with lightweight-charts `SeriesType`

## [0.3.5] - 2025-05-19
### Feat
- add chart `onDblClick` prop to handle double-click event subscription
### Fix
- fix `PriceLine` price property change does not apply to price line on the chart

## [0.3.4] - 2025-05-09
### Fix
- fix time scale options not being applied on init
### Feat
- add `<TimeScaleFitContentTrigger>` component

## [0.3.3] - 2025-04-21
### Feat
- drop commonjs support

## [0.3.2] - 2025-04-21
### Fix
- fix typo in require exports in package.json

## [0.3.1] - 2025-04-21
### Fix
- fix chart component incorrect typngs (#64)

## [0.3.0] - 2025-04-21
### Feat
- add `containerProps` and `options` to Chart props
- add `isPane` series prop

## [0.2.1] - 2025-04-08
### Fix
- apply price scale options after changing price scale id

## [0.2.0] - 2025-04-05
### Fix 
- fix rendering in strict mode

## [0.1.2] - 2025-04-05
### Feat
- add WatermarkText and WatermarkImage components

## [0.1.1] - 2025-04-03
### Fix
- fix empty markers on init issue
### Feat
- make series and markers reactive by default

## [0.1.0] - 2025-03-31
### Feat
- migrate to lightweight-charts v5
- add range switcher to examples

### Fix
- fix typescript series typings and add generic forwardref

## [0.0.4] - 2025-03-29
### Feat
- add custom series

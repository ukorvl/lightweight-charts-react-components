import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import { useState, type ReactElement } from "react";
import { samplesLinks } from "@/samples";
import { getTabA11yProps, TabPanel } from "@/ui/TabPanel";
import {
  AreaSeries,
  CustomChart,
  LineSeries,
  OptionsChart,
  TimeScale,
  TimeScaleFitContentTrigger,
  YieldCurveChart,
} from "lightweight-charts-react-components";
import {
  chartTypeTabs,
  customChartData,
  customChartOptions,
  customSeriesOptions,
  optionsChartData,
  optionsChartOptions,
  optionsSeriesOptions,
  QuarterScaleBehavior,
  yieldCurveAreaData,
  yieldCurveAreaOptions,
  yieldCurveChartOptions,
  yieldCurveLineData,
  yieldCurveLineOptions,
  type ChartTypeTab,
} from "./chartTypesShared";
import { ChartWidgetCard } from "../../ui/ChartWidgetCard";
import type { Time } from "lightweight-charts";

const chartContainerProps = {
  style: {
    flexGrow: "1",
  },
} as const;

const OptionsChartExample = () => {
  return (
    <OptionsChart options={optionsChartOptions} containerProps={chartContainerProps}>
      <LineSeries
        data={optionsChartData}
        options={optionsSeriesOptions}
        reactive={false}
      />
      <TimeScale>
        <TimeScaleFitContentTrigger deps={[]} />
      </TimeScale>
    </OptionsChart>
  );
};

const YieldCurveChartExample = () => {
  return (
    <YieldCurveChart
      options={yieldCurveChartOptions}
      containerProps={chartContainerProps}
    >
      <AreaSeries
        data={yieldCurveAreaData}
        options={yieldCurveAreaOptions}
        reactive={false}
      />
      <LineSeries
        data={yieldCurveLineData}
        options={yieldCurveLineOptions}
        reactive={false}
      />
      <TimeScale>
        <TimeScaleFitContentTrigger deps={[]} />
      </TimeScale>
    </YieldCurveChart>
  );
};

const CustomChartExample = () => {
  const [quarterScaleBehavior] = useState(() => new QuarterScaleBehavior());

  return (
    <CustomChart<Time, QuarterScaleBehavior>
      horzScaleBehavior={quarterScaleBehavior}
      options={customChartOptions}
      containerProps={chartContainerProps}
    >
      <LineSeries data={customChartData} options={customSeriesOptions} reactive={false} />
      <TimeScale>
        <TimeScaleFitContentTrigger deps={[]} />
      </TimeScale>
    </CustomChart>
  );
};

const chartTypeComponentMap: Record<ChartTypeTab, () => ReactElement> = {
  Options: OptionsChartExample,
  "Yield curve": YieldCurveChartExample,
  Custom: CustomChartExample,
};

const ChartTypes = () => {
  const [activeTab, setActiveTab] = useState<ChartTypeTab>("Options");
  const ActiveChart = chartTypeComponentMap[activeTab];

  return (
    <ChartWidgetCard
      title="Chart types"
      subTitle="Options, yield curve, and custom horizontal scale wrappers"
      sampleConfig={samplesLinks.ChartTypes}
    >
      <Tabs
        value={activeTab}
        onChange={(_, newValue: ChartTypeTab) => setActiveTab(newValue)}
        aria-label="chart types tabs"
        sx={{ marginBottom: 2 }}
        allowScrollButtonsMobile
        variant="scrollable"
        scrollButtons="auto"
      >
        {chartTypeTabs.map(key => (
          <Tab
            key={key}
            value={key}
            label={key}
            {...getTabA11yProps("chart-types", key)}
          />
        ))}
      </Tabs>
      <TabPanel sampleId="chart-types" tabValue={activeTab}>
        <ActiveChart />
      </TabPanel>
    </ChartWidgetCard>
  );
};

export { ChartTypes };

import { useState } from "react";
import { chartCommonOptions } from "@/common/chartCommonOptions";
import { samplesLinks } from "@/samples";
import { ChartWidgetCard } from "@/ui/ChartWidgetCard";
import {
  Chart,
  CustomSeries as CustomSeriesComponent,
  TimeScale,
  TimeScaleFitContentTrigger,
} from "lightweight-charts-react-components";
import { GroupedBarsSeries } from "./plugin";

const CustomSeries = () => {
  // The plugin is only used when the series is created, so create it once per component instance.
  const [groupedBarsPlugin] = useState(() => new GroupedBarsSeries());

  return (
    <ChartWidgetCard
      title="Custom series"
      subTitle="Custom series plugin usage (grouped bars)"
      sampleConfig={samplesLinks.CustomSeries}
    >
      <Chart options={chartCommonOptions} containerProps={{ style: { flexGrow: "1" } }}>
        <CustomSeriesComponent
          data={[
            {
              time: "2021-01-01",
              customValues: {
                values: [1, 2, 3],
              },
            },
            {
              time: "2021-01-02",
              customValues: {
                values: [2, 3, 4],
              },
            },
            {
              time: "2021-01-03",
              customValues: {
                values: [3, 4, 5],
              },
            },
          ]}
          plugin={groupedBarsPlugin}
        />
        <TimeScale>
          <TimeScaleFitContentTrigger deps={[]} />
        </TimeScale>
      </Chart>
    </ChartWidgetCard>
  );
};

export { CustomSeries };

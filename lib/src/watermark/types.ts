import type {
  DeepPartial,
  IImageWatermarkPluginApi,
  ITextWatermarkPluginApi,
  ImageWatermarkOptions,
  TextWatermarkOptions,
  Time,
} from "lightweight-charts";

/**
 * Watermark types supported by the library.
 * - `text`: A text watermark.
 * - `image`: An image watermark.
 */
export type WatermarkType = "text" | "image";

/**
 * Unique properties for the text watermark component.
 */
export type TextWatermarkProps = DeepPartial<TextWatermarkOptions>;

/**
 * Unique properties for the image watermark component.
 */
export type ImageWatermarkProps = {
  src: string;
} & DeepPartial<ImageWatermarkOptions>;

/**
 * Watermark component properties that can be used to create either a text or image watermark.
 */
export type WatermarkProps<T extends WatermarkType> = {
  type: T;
} & (T extends "text" ? TextWatermarkProps : ImageWatermarkProps);

/**
 * Watermark API reference type that can be used to access the watermark plugin API.
 */
export type WatermarkApiRef<
  T extends WatermarkType,
  HorzScaleItem = Time,
> = T extends "text"
  ? {
      /**
       * @internal
       */
      _watermark: ITextWatermarkPluginApi<HorzScaleItem> | null;
      api: () => ITextWatermarkPluginApi<HorzScaleItem> | null;
      /**
       * Function to initialize the watermark plugin API.
       *
       * @deprecated Will be removed from the public type in the next major version. Change the React `key`
       * of the component to recreate it.
       */
      init: () => ITextWatermarkPluginApi<HorzScaleItem> | null;
      /**
       * Function to clear the watermark plugin API.
       *
       * @deprecated Will be removed from the public type in the next major version. Change the React `key`
       * of the component to recreate it.
       */
      clear: () => void;
    }
  : {
      /**
       * @internal
       */
      _watermark: IImageWatermarkPluginApi<HorzScaleItem> | null;
      api: () => IImageWatermarkPluginApi<HorzScaleItem> | null;
      /**
       * Function to initialize the watermark plugin API.
       *
       * @deprecated Will be removed from the public type in the next major version. Change the React `key`
       * of the component to recreate it.
       */
      init: () => IImageWatermarkPluginApi<HorzScaleItem> | null;
      /**
       * Function to clear the watermark plugin API.
       *
       * @deprecated Will be removed from the public type in the next major version. Change the React `key`
       * of the component to recreate it.
       */
      clear: () => void;
    };

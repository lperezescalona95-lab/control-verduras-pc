declare module 'xlsx-js-style' {
  import type * as XLSXTypes from 'xlsx';

  export interface ExcelColor {
    rgb?: string;
    argb?: string;
    theme?: number;
    tint?: number;
  }

  export interface ExcelBorderSide {
    style?: 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
    color?: ExcelColor;
  }

  export interface ExcelCellStyle {
    fill?: {
      patternType?: 'solid' | 'none';
      fgColor?: ExcelColor;
      bgColor?: ExcelColor;
    };
    font?: {
      name?: string;
      sz?: number;
      bold?: boolean;
      italic?: boolean;
      underline?: boolean;
      color?: ExcelColor;
    };
    alignment?: {
      horizontal?: 'left' | 'center' | 'right' | 'fill' | 'justify';
      vertical?: 'top' | 'center' | 'bottom';
      wrapText?: boolean;
      indent?: number;
    };
    border?: {
      top?: ExcelBorderSide;
      bottom?: ExcelBorderSide;
      left?: ExcelBorderSide;
      right?: ExcelBorderSide;
    };
    numFmt?: string;
  }

  export interface StyledCellObject extends XLSXTypes.CellObject {
    s?: ExcelCellStyle;
  }

  export type StyledWorkSheet = Record<string, StyledCellObject | unknown>;

  const XLSX: typeof XLSXTypes;
  export default XLSX;
}

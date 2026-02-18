import * as React from "react";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  CopyIcon,
  ItalicIcon,
  PaletteIcon,
  TableMergeCellsIcon,
  TableSplitCellsIcon,
} from "outline-icons";
import styled from "styled-components";
import type { TableHorizontalAlign } from "@shared/types";
import ColorPicker from "@shared/components/ColorPicker";
import CircleIcon from "~/components/Icons/CircleIcon";
import Tooltip from "~/components/Tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/primitives/Popover";
import ToolbarButton from "~/editor/components/ToolbarButton";
import { useTranslation } from "react-i18next";

type Props = {
  /** Whether toolbar actions should be read-only. */
  readOnly: boolean;
  /** Whether there is an active selection. */
  hasSelection: boolean;
  /** Current horizontal alignment; null means mixed values. */
  align: TableHorizontalAlign | null;
  /** Whether bold is active for selected cells. */
  boldActive: boolean;
  /** Whether italic is active for selected cells. */
  italicActive: boolean;
  /** Active text color. */
  textColor?: string;
  /** Active background color. */
  backgroundColor?: string;
  /** Whether merge action is available. */
  canMerge: boolean;
  /** Whether split action is available. */
  canSplit: boolean;
  /** Whether format painter is active. */
  formatPainterActive: boolean;
  /** Sets horizontal alignment. */
  onSetAlign: (align: TableHorizontalAlign) => void;
  /** Toggles bold style. */
  onToggleBold: () => void;
  /** Toggles italic style. */
  onToggleItalic: () => void;
  /** Sets text color. */
  onSetTextColor: (color: string) => void;
  /** Sets background color. */
  onSetBackgroundColor: (color: string) => void;
  /** Merges selected cells. */
  onMerge: () => void;
  /** Splits selected merged cells. */
  onSplit: () => void;
  /** Toggles format painter mode. */
  onToggleFormatPainter: () => void;
};

/**
 * Table toolbar for spreadsheet-like style actions.
 *
 * @param props Toolbar props.
 * @returns Toolbar element.
 */
function TableToolbar(props: Props) {
  const { t } = useTranslation();
  const {
    readOnly,
    hasSelection,
    align,
    boldActive,
    italicActive,
    textColor,
    backgroundColor,
    canMerge,
    canSplit,
    formatPainterActive,
    onSetAlign,
    onToggleBold,
    onToggleItalic,
    onSetTextColor,
    onSetBackgroundColor,
    onMerge,
    onSplit,
    onToggleFormatPainter,
  } = props;

  const disabled = readOnly || !hasSelection;

  return (
    <Wrapper>
      <Group>
        <Tooltip content={t("Align left")}>
          <ToolbarButton
            active={align === "left"}
            disabled={disabled}
            onClick={() => onSetAlign("left")}
          >
            <AlignLeftIcon />
          </ToolbarButton>
        </Tooltip>
        <Tooltip content={t("Align center")}>
          <ToolbarButton
            active={align === "center"}
            disabled={disabled}
            onClick={() => onSetAlign("center")}
          >
            <AlignCenterIcon />
          </ToolbarButton>
        </Tooltip>
        <Tooltip content={t("Align right")}>
          <ToolbarButton
            active={align === "right"}
            disabled={disabled}
            onClick={() => onSetAlign("right")}
          >
            <AlignRightIcon />
          </ToolbarButton>
        </Tooltip>
      </Group>

      <Separator />

      <Group>
        <Tooltip content={t("Bold")}>
          <ToolbarButton active={boldActive} disabled={disabled} onClick={onToggleBold}>
            <BoldIcon />
          </ToolbarButton>
        </Tooltip>
        <Tooltip content={t("Italic")}>
          <ToolbarButton
            active={italicActive}
            disabled={disabled}
            onClick={onToggleItalic}
          >
            <ItalicIcon />
          </ToolbarButton>
        </Tooltip>
      </Group>

      <Separator />

      <Group>
        <Popover>
          <Tooltip content={t("Text color")}>
            <PopoverTrigger asChild>
              <ToolbarButton disabled={disabled}>
                {textColor ? <CircleIcon color={textColor} /> : <PaletteIcon />}
              </ToolbarButton>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent width={260} shrink>
            <ColorPicker
              alpha
              activeColor={textColor}
              onSelect={onSetTextColor}
            />
          </PopoverContent>
        </Popover>
        <Popover>
          <Tooltip content={t("Background color")}>
            <PopoverTrigger asChild>
              <ToolbarButton disabled={disabled}>
                {backgroundColor ? (
                  <CircleIcon color={backgroundColor} />
                ) : (
                  <PaletteIcon />
                )}
              </ToolbarButton>
            </PopoverTrigger>
          </Tooltip>
          <PopoverContent width={260} shrink>
            <ColorPicker
              alpha
              activeColor={backgroundColor}
              onSelect={onSetBackgroundColor}
            />
          </PopoverContent>
        </Popover>
      </Group>

      <Separator />

      <Group>
        <Tooltip content={t("Merge cells")}>
          <ToolbarButton disabled={readOnly || !canMerge} onClick={onMerge}>
            <TableMergeCellsIcon />
          </ToolbarButton>
        </Tooltip>
        <Tooltip content={t("Split cells")}>
          <ToolbarButton disabled={readOnly || !canSplit} onClick={onSplit}>
            <TableSplitCellsIcon />
          </ToolbarButton>
        </Tooltip>
        <Tooltip content={t("Format painter")}>
          <ToolbarButton
            active={formatPainterActive}
            disabled={disabled}
            onClick={onToggleFormatPainter}
          >
            <CopyIcon />
          </ToolbarButton>
        </Tooltip>
      </Group>
    </Wrapper>
  );
}

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 42px;
  padding: 6px 20px;
  border-bottom: 1px solid ${(props) => props.theme.divider};
  background: ${(props) => props.theme.backgroundSecondary};
  overflow-x: auto;
`;

const Group = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

const Separator = styled.div`
  width: 1px;
  height: 18px;
  background: ${(props) => props.theme.divider};
  flex-shrink: 0;
`;

export default React.memo(TableToolbar);

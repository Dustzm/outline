import { observer } from "mobx-react";
import { useTranslation } from "react-i18next";
import styled, { useTheme } from "styled-components";
import Icon from "@shared/components/Icon";
import type Document from "~/models/Document";
import { Action, Separator } from "~/components/Actions";
import Collaborators from "~/components/Collaborators";
import DocumentBreadcrumb from "~/components/DocumentBreadcrumb";
import Flex from "~/components/Flex";
import Header from "~/components/Header";
import Star from "~/components/Star";
import usePolicy from "~/hooks/usePolicy";
import DocumentMenu from "~/menus/DocumentMenu";
import NewChildDocumentMenu from "~/menus/NewChildDocumentMenu";
import ShareButton from "~/scenes/Document/components/ShareButton";

type Props = {
  /** The table document. */
  document: Document;
  /** Whether this is a shared, read-only table view. */
  forceReadOnly?: boolean;
};

/**
 * Renders a document-style header for table documents without ToC controls.
 *
 * @param props The component props.
 * @returns The table header element.
 */
function TableHeader({ document, forceReadOnly }: Props) {
  const { t } = useTranslation();
  const theme = useTheme();
  const can = usePolicy(document);

  return (
    <StyledHeader
      hasSidebar
      left={
        <DocumentBreadcrumb document={document}>
          <Star document={document} color={theme.textSecondary} />
        </DocumentBreadcrumb>
      }
      title={
        <Flex gap={4} align="center">
          {document.icon && (
            <Icon
              value={document.icon}
              initial={document.initial}
              color={document.color ?? undefined}
            />
          )}
          {document.title || t("Untitled")}
        </Flex>
      }
      actions={({ isCompact }) => (
        <>
          {!document.isDeleted && can.listViews && (
            <Collaborators document={document} limit={isCompact ? 3 : undefined} />
          )}
          {!forceReadOnly && !document.isDeleted && can.update && (
            <Action>
              <ShareButton document={document} />
            </Action>
          )}
          {!forceReadOnly &&
            can.update &&
            can.createChildDocument &&
            !isCompact && (
              <Action>
                <NewChildDocumentMenu document={document} />
              </Action>
            )}
          <Separator />
          <Action>
            <DocumentMenu document={document} align="end" neutral />
          </Action>
        </>
      )}
    />
  );
}

const StyledHeader = styled(Header)`
  background: ${(props) => props.theme.background};
`;

export default observer(TableHeader);

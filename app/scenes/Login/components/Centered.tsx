import styled from "styled-components";
import Flex from "@shared/components/Flex";

export const Centered = styled(Flex).withConfig({
  shouldForwardProp: (prop) => prop !== "maxWidth",
}).attrs({
  align: "center",
  justify: "center",
  column: true,
  auto: true,
})<{
  maxWidth?: number;
}>`
  user-select: none;
  width: 90vw;
  height: 100%;
  max-width: ${(props) => (props.maxWidth ? `${props.maxWidth}px` : "320px")};
  margin: 0 auto;
`;

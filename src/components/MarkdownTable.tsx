import {
  Children,
  cloneElement,
  isValidElement,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

/**
 * Markdown tables: one shared width per column (measured from the widest
 * cell) so header titles line up with the body grid, cell text wrapped, and
 * horizontal scrolling (with a transient scrollbar) only when the grid is
 * wider than the reading column. A scrollable table fades out at its
 * trailing edge until scrolled to the end, so cut-off columns read as more
 * content. Fits-in-viewport tables stay static.
 */
export function MarkdownTable({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const [viewportW, setViewportW] = useState(0);
  const [contentW, setContentW] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  // Latest offset and widths, read by every handler: layout and content-size
  // events can land in one batch, before state from the other is rendered.
  const scroll = useRef({ x: 0, viewport: 0, content: 0 });
  const [measured, setMeasured] = useState<number[][]>([]);
  const colWidths = useMemo(() => {
    const cols: number[] = [];
    for (const row of measured) {
      row.forEach((value, index) => {
        cols[index] = Math.max(cols[index] ?? 0, value);
      });
    }
    return cols;
  }, [measured]);

  const handleCellLayout = useCallback((row: number, col: number, width: number) => {
    const w = Math.ceil(width);
    setMeasured(prev => {
      if (prev[row]?.[col] === w) {
        return prev;
      }
      const next = prev.map(cells => [...cells]);
      (next[row] ??= [])[col] = w;
      return next;
    });
  }, []);

  const rowCounter = { index: 0 };
  const grid = mapRows(children, rowCounter, (cell, row, col) => {
    const width = colWidths[col];
    return cloneElement(cell, {
      style: [cell.props.style, width ? { width, minWidth: width, maxWidth: width } : null],
      onLayout: (event: LayoutChangeEvent) =>
        handleCellLayout(row, col, event.nativeEvent.layout.width),
    });
  });
  // Epsilon avoids flicker from sub-pixel layout.
  const needsScroll = viewportW > 0 && contentW > viewportW + 1;
  const trackEnd = () => {
    const { x, viewport, content } = scroll.current;
    setAtEnd(x + viewport >= content - 1);
  };

  return (
    <View style={styles.frame}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        scrollEnabled={needsScroll}
        // Exception: tables may show a transient bar while scrolling.
        // Everywhere else in the app keeps indicators off.
        showsHorizontalScrollIndicator={needsScroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        scrollEventThrottle={32}
        onScroll={event => {
          const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
          scroll.current = {
            x: contentOffset.x,
            viewport: layoutMeasurement.width,
            content: contentSize.width,
          };
          trackEnd();
        }}
        onLayout={event => {
          const width = event.nativeEvent.layout.width;
          scroll.current.viewport = width;
          setViewportW(width);
          trackEnd();
        }}
        onContentSizeChange={width => {
          scroll.current.content = width;
          setContentW(width);
          trackEnd();
        }}
      >
        <View style={style}>{grid}</View>
      </ScrollView>
      {needsScroll && !atEnd ? (
        <View pointerEvents="none" style={styles.fade}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id="tableFade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={tokens.bg} stopOpacity="0" />
                <Stop offset="1" stopColor={tokens.bg} stopOpacity="1" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#tableFade)" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

type CellProps = {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
};

/**
 * The markdown renderer emits thead/tbody → tr → th/td as plain Views; rows
 * are the ones carrying our row direction. Walk that tree so every cell can
 * be measured and then pinned to its column's shared width.
 */
function mapRows(
  node: ReactNode,
  rowCounter: { index: number },
  visit: (cell: ReactElement<CellProps>, row: number, col: number) => ReactElement,
): ReactNode {
  return Children.map(node, child => {
    if (!isValidElement<CellProps>(child)) {
      return child;
    }
    const flat = StyleSheet.flatten(child.props.style) ?? {};
    if (flat.flexDirection === 'row') {
      const row = rowCounter.index++;
      const cells = Children.map(child.props.children, (cell, col) =>
        isValidElement<CellProps>(cell) ? visit(cell, row, col) : cell,
      );
      return cloneElement(child, { children: cells });
    }
    return cloneElement(child, {
      children: mapRows(child.props.children, rowCounter, visit),
    });
  });
}

const styles = StyleSheet.create({
  frame: {
    marginVertical: 6,
  },
  content: {
    flexGrow: 0,
  },
  fade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 32,
  },
});

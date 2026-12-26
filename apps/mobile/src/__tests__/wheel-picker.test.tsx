/// <reference types="jest" />

import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { WheelColumn } from '@/components/ui/WheelPicker';
import { ThemeProvider } from '@/theme/ThemeProvider';

const options = [
  { label: '0', value: 0 },
  { label: '1', value: 1 },
  { label: '2', value: 2 },
];

describe('WheelColumn web scrolling', () => {
  const originalOS = Platform.OS;

  beforeAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  });

  it('commits the selected value from onScroll when momentum-end events are unavailable', async () => {
    const onChange = jest.fn();

    const { container } = await render(
      <ThemeProvider>
        <WheelColumn
          options={options}
          selectedValue={0}
          onChange={onChange}
          accessibilityLabel="Hours"
        />
      </ThemeProvider>,
    );

    const scrollView = container.queryAll(
      (node) => typeof node.props.onScroll === 'function' && 'onMomentumScrollEnd' in node.props,
    )[0];
    expect(scrollView).toBeDefined();

    await fireEvent.scroll(scrollView, {
      nativeEvent: { contentOffset: { x: 0, y: 88 } },
    });

    expect(onChange).toHaveBeenCalledWith(2);
  });
});

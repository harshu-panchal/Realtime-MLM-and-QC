import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

/*
 * The web's DeliveryVan (components/LaundryArt.jsx + LaundryScene.css) on its 320 × 300
 * canvas: speed lines streak past, the van bobs, the wheel hubs spin, a sparkle twinkles.
 * Each moving part is its own layer so it can be animated natively.
 */
const W = 320;
const H = 300;
const SPARKLE = 'M0-24C3-8 8-3 24 0 8 3 3 8 0 24-3 8-8 3-24 0-8-3-3-8 0-24z';
const WHEELS = [104, 246];
const SPEED = [
  { d: 'M10 128h38', delay: 0 },
  { d: 'M4 166h26', delay: 0.45 },
  { d: 'M16 204h32', delay: 0.9 },
];
const SPEED_MS = 1300;

function Gradients() {
  return (
    <Defs>
      <LinearGradient id="cream" x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#dedad5" />
        <Stop offset="0.3" stopColor="#fdfcfa" />
        <Stop offset="0.7" stopColor="#ece9e4" />
        <Stop offset="1" stopColor="#c2bdb9" />
      </LinearGradient>
      <LinearGradient id="blue" x1="0.2" y1="0" x2="0.75" y2="1">
        <Stop offset="0" stopColor="#8fd0ff" />
        <Stop offset="0.5" stopColor="#4a9cf0" />
        <Stop offset="1" stopColor="#2266c4" />
      </LinearGradient>
      <LinearGradient id="metal" x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor="#f4f6f9" />
        <Stop offset="1" stopColor="#9aa4b4" />
      </LinearGradient>
      <RadialGradient id="shadow">
        <Stop offset="0" stopColor="#233152" stopOpacity="0.32" />
        <Stop offset="1" stopColor="#233152" stopOpacity="0" />
      </RadialGradient>
    </Defs>
  );
}

/** A keyframe curve (points over 0..1) started `phase` of the way through, for interpolate(). */
function phased(points, phase) {
  if (!phase) return { inputRange: points.map((p) => p[0]), outputRange: points.map((p) => p[1]) };
  const valueAt = (x) => {
    for (let i = 1; i < points.length; i += 1) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
    }
    return points[points.length - 1][1];
  };
  const shifted = [];
  points.forEach(([x, y]) => {
    if (x >= phase) shifted.push([x - phase, y]);
    if (x <= phase) shifted.push([x + 1 - phase, y]);
  });
  shifted.push([0, valueAt(phase)], [1, valueAt(phase)]);
  shifted.sort((a, b) => a[0] - b[0]);
  const unique = shifted.filter((p, i) => i === 0 || p[0] > shifted[i - 1][0] + 1e-6);
  return { inputRange: unique.map((p) => p[0]), outputRange: unique.map((p) => p[1]) };
}

function useLoop(duration, easing = Easing.linear) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [value, duration, easing]);
  return value;
}

const easeInOut = Easing.bezier(0.42, 0, 0.58, 1);

export default function VanArt({ width, height, style }) {
  const scale = Math.min(width / W, height / H);
  const left = (width - W * scale) / 2;
  const top = (height - H * scale) / 2;
  const speed = useLoop(SPEED_MS);
  const bob = useLoop(420, easeInOut);
  const spin = useLoop(1600);
  const twinkle = useLoop(2400, easeInOut);

  const layer = { position: 'absolute', left, top, width: W * scale, height: H * scale };
  const canvas = (children, key) => (
    <Svg key={key} width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
      <Gradients />
      {children}
    </Svg>
  );

  return (
    <View style={[{ width, height }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={layer}>{canvas(<Ellipse cx="160" cy="272" rx="125" ry="22" fill="url(#shadow)" />)}</View>

      {SPEED.map(({ d, delay }) => {
        const phase = delay / (SPEED_MS / 1000);
        const opacity = speed.interpolate(phased([[0, 0], [0.4, 1], [1, 0]], phase));
        const translateX = speed.interpolate(phased([[0, 20 * scale], [1, -14 * scale]], phase));
        return (
          <Animated.View key={d} style={[layer, { opacity, transform: [{ translateX }] }]}>
            {canvas(<Path d={d} stroke="#fff" strokeWidth="7" strokeLinecap="round" />)}
          </Animated.View>
        );
      })}

      <Animated.View
        style={[
          layer,
          { transform: [{ translateY: bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -3 * scale, 0] }) }] },
        ]}
      >
        {canvas(
          <G>
            <Rect x="52" y="86" width="164" height="144" rx="22" fill="url(#cream)" />
            <Path d="M206 118h44q14 0 22 14l22 40q4 7 4 15v31q0 12-12 12h-80z" fill="url(#blue)" />
            <Path d="M222 132h26q8 0 12 7l16 31h-54z" fill="#dcefff" />
            <Path d="M229 141l-1 20" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
            <Rect x="52" y="196" width="164" height="18" fill="url(#blue)" />
            <Circle cx="134" cy="142" r="34" fill="url(#blue)" />
            <G fill="#fff">
              <Rect x="116" y="146" width="36" height="10" rx="5" />
              <Rect x="119" y="133" width="30" height="10" rx="5" />
              <Rect x="123" y="120" width="22" height="10" rx="5" />
            </G>
            <Rect x="282" y="190" width="14" height="14" rx="5" fill="#ffd76a" />
          </G>,
        )}
      </Animated.View>

      <View style={layer}>{canvas(WHEELS.map((x) => <Circle key={x} cx={x} cy="234" r="30" fill="#26324d" />))}</View>

      {WHEELS.map((x) => (
        <Animated.View
          key={x}
          style={{
            position: 'absolute',
            left: left + (x - 15) * scale,
            top: top + 219 * scale,
            width: 30 * scale,
            height: 30 * scale,
            transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
          }}
        >
          <Svg width="100%" height="100%" viewBox="0 0 30 30">
            <Gradients />
            <Circle cx="15" cy="15" r="15" fill="url(#metal)" />
            <Path d="M1 15h28M15 1v28" stroke="#5b667d" strokeWidth="4" strokeLinecap="round" />
          </Svg>
        </Animated.View>
      ))}

      <Animated.View
        style={{
          position: 'absolute',
          left: left + (274 - 24 * 0.9) * scale,
          top: top + (64 - 24 * 0.9) * scale,
          width: 48 * 0.9 * scale,
          height: 48 * 0.9 * scale,
          transform: [{ scale: twinkle.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.65, 1] }) }],
        }}
      >
        <Svg width="100%" height="100%" viewBox="-24 -24 48 48">
          <Path d={SPARKLE} fill="#fff" />
        </Svg>
      </Animated.View>
    </View>
  );
}

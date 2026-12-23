import { Component } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { Button } from './Button';

/** One app-level guard: a crashed screen shows this (with the error) instead of a blank page. */
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={styles.center}>
        <Text style={styles.text}>Something went wrong.</Text>
        <Text selectable style={styles.detail}>
          {String(this.state.error?.message ?? this.state.error)}
        </Text>
        <Button variant="soft" onPress={() => this.setState({ error: null })}>
          Try again
        </Button>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: colors.white },
  text: { fontSize: 16, color: colors.ink, textAlign: 'center' },
  detail: { fontSize: 12, color: colors.muted, textAlign: 'center' },
});

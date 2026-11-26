import React from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {KycTheme, withOpacity} from '../theme/kycTheme';

interface LoaderProps {
  /** Ignored for copy — web parity always shows Please wait / Redirecting securely... */
  message?: string;
  /** When true, no dimmed card — plain centered spinner (stepper layouts). */
  minimal?: boolean;
  /** Spinner + copy only (no flex fill) — embed under logo / overlays. */
  inline?: boolean;
}

function LoaderCopy() {
  return (
    <View style={styles.center}>
      <View style={styles.spinnerBox}>
        <ActivityIndicator size="large" color={KycTheme.primary} />
      </View>
      <View style={{height: 14}} />
      <Text style={styles.title}>Please wait</Text>
      <View style={{height: 4}} />
      <Text style={styles.subtitle}>Redirecting securely...</Text>
    </View>
  );
}

/**
 * Full-screen / step loader — matches live.meon.co.in redirect UI:
 * spinner + "Please wait" + "Redirecting securely..."
 */
export function Loader({minimal = false, inline = false}: LoaderProps) {
  if (inline) return <LoaderCopy />;

  if (minimal) {
    return (
      <View style={styles.minimalContainer}>
        <LoaderCopy />
      </View>
    );
  }

  return (
    <View style={styles.standardContainer}>
      <View style={styles.card}>
        <LoaderCopy />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  minimalContainer: {
    flex: 1,
    backgroundColor: KycTheme.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {alignItems: 'center', paddingHorizontal: 24},
  spinnerBox: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: KycTheme.textPrimary,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: KycTheme.textSecondary,
    textAlign: 'center',
  },
  standardContainer: {
    flex: 1,
    backgroundColor: withOpacity(KycTheme.background, 0.98),
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    paddingHorizontal: 28,
    paddingVertical: 28,
    marginHorizontal: 32,
    maxWidth: 300,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    alignItems: 'center',
  },
});

import React, {useCallback, useEffect, useRef, useState} from 'react';
import {StyleSheet, View} from 'react-native';
import {useConnectivity} from '../services/connectivityController';
import {NoInternetScreen} from './NoInternetScreen';
import {StartupSplash} from './StartupSplash';

/** Keeps the app mounted and covers it with offline UI when disconnected. */
export function AppConnectivityGate({children}: {children: React.ReactNode}) {
  const connectivity = useConnectivity();
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onRetry = useCallback(async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      await connectivity.recheck();
    } finally {
      retryingRef.current = false;
      if (mounted.current) setRetrying(false);
    }
  }, [connectivity]);

  return (
    <View style={{flex: 1}}>
      {children}
      {connectivity.isChecking ? (
        <View style={StyleSheet.absoluteFill}>
          <StartupSplash />
        </View>
      ) : null}
      {connectivity.showNoInternet ? (
        <View style={StyleSheet.absoluteFill}>
          <NoInternetScreen onRetry={onRetry} isRetrying={retrying || connectivity.isChecking} />
        </View>
      ) : null}
    </View>
  );
}

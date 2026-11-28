import React, {useState} from 'react';
import {ActivityIndicator, Image, Text, View} from 'react-native';
import {KycTheme, MaterialColors} from '../theme/kycTheme';

interface Props {
  /** Raw base64 payload (no data-URI prefix) – Flutter `Image.memory`. */
  base64?: string | null;
  /** Remote url – Flutter `Image.network` with loading + error builders. */
  url?: string | null;
}

/** DigiLocker Aadhaar photo: compact passport thumbnail (not full-bleed 4:3). */
export function AadharImagePreview({base64, url}: Props) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  return (
    <View style={{alignItems: 'center', alignSelf: 'stretch', marginBottom: 4}}>
      <View
        style={{
          width: 112,
          height: 140,
          borderRadius: 10,
          overflow: 'hidden',
          backgroundColor: MaterialColors.greyShade200,
          borderWidth: 1,
          borderColor: KycTheme.border,
        }}>
        {base64 != null ? (
          <Image
            source={{uri: `data:image/png;base64,${base64}`}}
            resizeMode="cover"
            style={{width: '100%', height: '100%'}}
          />
        ) : failed ? (
          <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8}}>
            <Text style={{fontSize: 11, color: KycTheme.textSecondary, textAlign: 'center'}}>
              Preview not available
            </Text>
          </View>
        ) : (
          <>
            <Image
              key={url ?? ''}
              source={{uri: url ?? ''}}
              resizeMode="cover"
              style={{width: '100%', height: '100%'}}
              onLoadEnd={() => setLoading(false)}
              onError={() => setFailed(true)}
            />
            {loading ? (
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <ActivityIndicator color={KycTheme.primary} />
              </View>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}

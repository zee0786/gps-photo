// import { Platform, StyleSheet } from 'react-native';
// import { SafeAreaView } from 'react-native-safe-area-context';

// import { AnimatedIcon } from '@/components/animated-icon';
// import { ThemedText } from '@/components/themed-text';
// import { ThemedView } from '@/components/themed-view';
// import { WebBadge } from '@/components/web-badge';


import { MaxContentWidth } from '@/constants/theme';
import Checkbox from 'expo-checkbox';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import {
  Alert,
  Button,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

export default function WatermarkScreen() {
  // Replace with your real subscription check
  const [isPaidSubscriber, setIsPaidSubscriber] = useState(false);

  // Image & aspect ratio state
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(1);

  // Extracted metadata & custom text
  const [gpsCoords, setGpsCoords] = useState<string | null>(null);
  const [hasExifGps, setHasExifGps] = useState<boolean>(false);
  const [timestamp, setTimestamp] = useState<string | null>(null);
  const [customText, setCustomText] = useState<string>('');

  // Checkbox states
  const [includeGps, setIncludeGps] = useState(true);
  const [includeTimestamp, setIncludeTimestamp] = useState(true);
  const [includeCustomText, setIncludeCustomText] = useState(false);

  const imageContainerRef = useRef<View>(null);

  const formatTimestamp = (exifDate?: string) => {
    if (exifDate) {
      const [datePart, timePart] = exifDate.split(' ');
      return `${datePart.replace(/:/g, '-')} ${timePart?.slice(0, 5) ?? ''}`.trim();
    }
    return new Date().toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Reusable helper to request permission & fetch live device GPS
  const requestAndFetchLiveGps = async (): Promise<boolean> => {
    const existing = await Location.getForegroundPermissionsAsync();

    // If Android permanently blocked the prompt ("Don't ask again"), guide to Settings
    if (!existing.granted && !existing.canAskAgain) {
      Alert.alert(
        'Location Permission Blocked',
        'Location access was denied. Please enable Location permission in your device settings to stamp GPS coordinates.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
      setGpsCoords(null);
      setIncludeGps(false);
      return false;
    }

    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status === 'granted') {
      setGpsCoords('Fetching current GPS...');
      setIncludeGps(true);
      try {
        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        setGpsCoords(`${loc.coords.latitude.toFixed(5)}, ${loc.coords.longitude.toFixed(5)}`);
        return true;
      } catch {
        Alert.alert('GPS Error', 'Unable to fetch location. Make sure device GPS/Location is turned on.');
        setGpsCoords(null);
        setIncludeGps(false);
        return false;
      }
    } else {
      // User denied permission -> uncheck the box
      setGpsCoords(null);
      setIncludeGps(false);
      return false;
    }
  };

  const processSelectedAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setImageUri(asset.uri);
    if (asset.width && asset.height) {
      setAspectRatio(asset.width / asset.height);
    }

    // 1. Date Timestamp (EXIF or current time fallback)
    const rawExifDate = asset.exif?.DateTimeOriginal || asset.exif?.DateTime;
    setTimestamp(formatTimestamp(rawExifDate));

    // 2. Check photo EXIF GPS first
    const lat = asset.exif?.GPSLatitude;
    const lng = asset.exif?.GPSLongitude;

    if (lat && lng && lat !== 0 && lng !== 0) {
      const latRef = asset.exif?.GPSLatitudeRef === 'S' ? -1 : 1;
      const lngRef = asset.exif?.GPSLongitudeRef === 'W' ? -1 : 1;
      setHasExifGps(true);
      setGpsCoords(`${(lat * latRef).toFixed(5)}, ${(lng * lngRef).toFixed(5)}`);
      setIncludeGps(true);
    } else {
      // No EXIF GPS -> request live GPS from user
      setHasExifGps(false);
      setGpsCoords(null);
      await requestAndFetchLiveGps();
    }
  };

  const pickFromGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      exif: true,
      quality: 1,
    });

    if (!result.canceled) {
      await processSelectedAsset(result.assets[0]);
    }
  };

  const captureFromCamera = async () => {
    const camPerm = await ImagePicker.requestCameraPermissionsAsync();
    if (!camPerm.granted) {
      Alert.alert('Permission needed', 'Allow camera access to take a photo.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      exif: true,
      quality: 1,
    });

    if (!result.canceled) {
      await processSelectedAsset(result.assets[0]);
    }
  };

  // Re-request GPS permission when the user checks the box again
  const handleGpsCheckboxChange = async (nextValue: boolean) => {
    if (!nextValue) {
      setIncludeGps(false);
      return;
    }

    // If photo already had EXIF GPS or we already fetched live coords, just check the box
    if (hasExifGps || (gpsCoords && gpsCoords !== 'Fetching current GPS...')) {
      setIncludeGps(true);
      return;
    }

    // Otherwise, re-request GPS permission and fetch coordinates
    await requestAndFetchLiveGps();
  };

  const handleCustomTextToggle = (nextValue: boolean) => {
    if (!isPaidSubscriber) {
      Alert.alert('Subscriber Feature', 'Custom text watermarks are available for paid subscribers only.');
      return;
    }
    setIncludeCustomText(nextValue);
  };

  const saveOrShareImage = async () => {
    try {
      const localUri = await captureRef(imageContainerRef, {
        format: 'jpg',
        quality: 1,
      });

      if (Platform.OS === 'web') {
        const downloadLink = document.createElement('a');
        downloadLink.href = localUri;
        downloadLink.download = 'gps-photo-watermarked.jpg';
        downloadLink.click();
        return;
      }

      await Sharing.shareAsync(localUri, {
        mimeType: 'image/jpeg',
        dialogTitle: 'Save or Share Watermarked Photo',
      });
    } catch (error) {
      console.error(error);
      Alert.alert('Error', 'Could not export image.');
    }
  };

  const showWatermarkBox =
    (includeGps && Boolean(gpsCoords)) ||
    (includeTimestamp && Boolean(timestamp)) ||
    (isPaidSubscriber && includeCustomText && customText.trim().length > 0);

  return (<SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {/* Dev toggle to test Free vs Paid Subscriber behavior */}
        {/* <Pressable
          style={styles.devBanner}
          onPress={() => {
            const next = !isPaidSubscriber;
            setIsPaidSubscriber(next);
            if (!next) setIncludeCustomText(false);
          }}
        >
          <Checkbox
            value={isPaidSubscriber}
            onValueChange={(next) => {
              setIsPaidSubscriber(next);
              if (!next) setIncludeCustomText(false);
            }}
          />
          <Text style={styles.devBannerText}>Simulate Paid Subscriber</Text>
        </Pressable> */}

        <View style={styles.buttonRow}>
          <Button title="Select from Gallery" onPress={pickFromGallery} />
          <Button title="Capture Photo" onPress={captureFromCamera} />
        </View>

        {imageUri && (
          <>
            {/* Image Preview + Corner Watermark */}
            <View
              ref={imageContainerRef}
              collapsable={false}
              style={[styles.imageWrapper, { aspectRatio }]}
            >
              <Image source={{ uri: imageUri }} style={styles.image} resizeMode="cover" />

              {showWatermarkBox && (
                <View style={styles.watermarkBox}>
                  {includeGps && gpsCoords && (
                    <Text style={styles.watermarkText}>📍 {gpsCoords}</Text>
                  )}
                  {includeTimestamp && timestamp && (
                    <Text style={styles.watermarkText}>🕒 {timestamp}</Text>
                  )}
                  {isPaidSubscriber && includeCustomText && customText.trim().length > 0 && (
                    <Text style={styles.watermarkCustomText}>{customText.trim()}</Text>
                  )}
                </View>
              )}
            </View>

            {/* Checkbox Options */}
            <View style={styles.controlsCard}>
              <Text style={styles.sectionTitle}>Watermark Options</Text>

              <Pressable
                style={styles.checkboxRow}
                onPress={() => handleGpsCheckboxChange(!includeGps)}
              >
                <Checkbox
                  value={includeGps}
                  onValueChange={handleGpsCheckboxChange}
                  color={includeGps ? '#2563eb' : undefined}
                />
                <Text style={styles.checkboxLabel}>GPS Coordinates</Text>
              </Pressable>

              <Pressable
                style={styles.checkboxRow}
                onPress={() => setIncludeTimestamp(!includeTimestamp)}
              >
                <Checkbox
                  value={includeTimestamp}
                  onValueChange={setIncludeTimestamp}
                  color={includeTimestamp ? '#2563eb' : undefined}
                />
                <Text style={styles.checkboxLabel}>Date Timestamp</Text>
              </Pressable>

              <Pressable
                style={styles.checkboxRow}
                onPress={() => handleCustomTextToggle(!includeCustomText)}
              >
                <Checkbox
                  value={includeCustomText}
                  onValueChange={handleCustomTextToggle}
                  disabled={!isPaidSubscriber}
                  color={includeCustomText ? '#2563eb' : undefined}
                />
                <Text style={[styles.checkboxLabel, !isPaidSubscriber && styles.disabledLabel]}>
                  Custom Text (up to 100 chars) {!isPaidSubscriber ? '🔒 Pro' : ''}
                </Text>
              </Pressable>

              {isPaidSubscriber && includeCustomText && (
                <View style={styles.inputContainer}>
                  <TextInput
                    style={styles.input}
                    placeholder="Type your watermark note..."
                    value={customText}
                    onChangeText={setCustomText}
                    maxLength={100}
                  />
                  <Text style={styles.charCount}>{customText.length}/100</Text>
                </View>
              )}
            </View>
            <Button
              title={gpsCoords === 'Fetching current GPS...' ? 'Fetching GPS...' : 'Save/Share Watermarked Photo'}
              onPress={saveOrShareImage}
              disabled={gpsCoords === 'Fetching current GPS...'}
            />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  container: {
    padding: 20,
    gap: 16,
    alignItems: 'center',
  },
  devBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fef3c7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    width: '100%',
    maxWidth: 360,
  },
  devBannerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#92400e',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
  },
  imageWrapper: {
    width: '100%',
    maxWidth: 360,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 6,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  watermarkBox: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    maxWidth: '82%',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    gap: 2,
  },
  watermarkText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
  },
  watermarkCustomText: {
    color: '#fde047',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  controlsCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#f4f4f5',
    padding: 14,
    borderRadius: 8,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#18181b',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkboxLabel: {
    fontSize: 14,
    color: '#27272a',
  },
  disabledLabel: {
    color: '#a1a1aa',
  },
  inputContainer: {
    marginTop: 4,
  },
  input: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 6,
    padding: 8,
    fontSize: 14,
  },
  charCount: {
    fontSize: 11,
    color: '#71717a',
    textAlign: 'right',
    marginTop: 4,
  },
});

// function getDevMenuHint() {
//   if (Platform.OS === 'web') {
//     return <ThemedText type="small">use browser devtools</ThemedText>;
//   }
//   if (Device.isDevice) {
//     return (
//       <ThemedText type="small">
//         shake device or press <ThemedText type="code">m</ThemedText> in terminal
//       </ThemedText>
//     );
//   }
//   const shortcut = Platform.OS === 'android' ? 'cmd+m (or ctrl+m)' : 'cmd+d';
//   return (
//     <ThemedText type="small">
//       press <ThemedText type="code">{shortcut}</ThemedText>
//     </ThemedText>
//   );
// }

// export default function HomeScreen() {
//   return (
//     <ThemedView style={styles.container}>
//       <SafeAreaView style={styles.safeArea}>
//         <ThemedView style={styles.heroSection}>
//           <AnimatedIcon />
//           <ThemedText type="title" style={styles.title}>
//             Welcome to GPS photo
//           </ThemedText>
//         </ThemedView>

//         {/* <ThemedText type="code" style={styles.code}>
//           get started
//         </ThemedText> */}

//         {/* <ThemedView type="backgroundElement" style={styles.stepContainer}>
//           <HintRow
//             title="Try editing"
//             hint={<ThemedText type="code">src/app/index.tsx</ThemedText>}
//           />
//           <HintRow title="Dev tools" hint={getDevMenuHint()} />
//           <HintRow
//             title="Fresh start"
//             hint={<ThemedText type="code">npm run reset-project</ThemedText>}
//           />
//         </ThemedView> */}

//         {Platform.OS === 'web' && <WebBadge />}
//       </SafeAreaView>
//     </ThemedView>
//   );
// }

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//     justifyContent: 'center',
//     flexDirection: 'row',
//   },
//   safeArea: {
//     flex: 1,
//     paddingHorizontal: Spacing.four,
//     alignItems: 'center',
//     gap: Spacing.three,
//     paddingBottom: BottomTabInset + Spacing.three,
//     maxWidth: MaxContentWidth,
//   },
//   heroSection: {
//     alignItems: 'center',
//     justifyContent: 'center',
//     flex: 1,
//     paddingHorizontal: Spacing.four,
//     gap: Spacing.four,
//   },
//   title: {
//     textAlign: 'center',
//   },
//   code: {
//     textTransform: 'uppercase',
//   },
//   stepContainer: {
//     gap: Spacing.three,
//     alignSelf: 'stretch',
//     paddingHorizontal: Spacing.three,
//     paddingVertical: Spacing.four,
//     borderRadius: Spacing.four,
//   },
// });

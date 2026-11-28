import * as React from 'react';
import { Button, SafeAreaView, StyleSheet, TextInput, View } from 'react-native';
import { Talksign } from 'talksign';
import { EchoPlayer, tokenFetch, useEchoStream } from '@talksign/react-native';

// Your own backend: it calls POST /v1/tokens with its secret key and returns { token, expires_at }.
// Never put an sk- key in the app.
const TOKEN_URL = process.env.EXPO_PUBLIC_TOKEN_URL ?? 'http://localhost:3000/talksign-token';

async function getToken() {
  const res = await fetch(TOKEN_URL, { method: 'POST' });
  if (!res.ok) throw new Error(`token endpoint answered ${res.status}`);
  return (await res.json()) as { token: string; expires_at: string };
}

export default function App() {
  const client = React.useMemo(
    () =>
      new Talksign({
        apiKey: 'tst_pending', // replaced on every request by tokenFetch
        baseURL: process.env.EXPO_PUBLIC_TALKSIGN_BASE_URL, // default https://api.talksign.co
        fetch: tokenFetch({ getToken }),
      }),
    [],
  );
  const echo = useEchoStream(client, { avatar: 'arthur', language: 'asl' });
  const [text, setText] = React.useState('Hello! Nice to meet you.');

  return (
    <SafeAreaView style={styles.root}>
      <EchoPlayer stream={echo.stream} captions="gloss" style={styles.player} />
      <View style={styles.row}>
        <TextInput style={styles.input} value={text} onChangeText={setText} />
      </View>
      <View style={styles.row}>
        <Button
          title="Sign it"
          onPress={() => {
            echo.pushText(text);
            echo.flush();
          }}
        />
        <Button title="Stop" onPress={echo.interrupt} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#fff' },
  player: { width: '100%', maxHeight: '70%' },
  row: { flexDirection: 'row', justifyContent: 'space-around', padding: 12 },
  input: { flex: 1, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 8 },
});

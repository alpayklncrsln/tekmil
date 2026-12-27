const HIDDEN_PART = /^\.(?!\.?$)/;
const SECRET_FILE = /^(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|credentials?|secrets?|(?:service[-_ ]?account|client_secret).*)(?:\.(?!pub$)[^.]+)?$|\.(?:env|pem|key|ppk|p12|pfx|jks|keystore|kdbx|ovpn)$/i;

export function isSecretFile(pathInFolder: string): boolean {
  const parts = pathInFolder.split(/[\\/]/);
  return parts.some((part) => HIDDEN_PART.test(part)) || SECRET_FILE.test(parts.at(-1)!);
}

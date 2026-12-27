const ERROR_NAMES: Record<string, string> = {
  NS_ERROR_UNKNOWN_HOST: "NAME_NOT_RESOLVED",
  NS_ERROR_CONNECTION_REFUSED: "CONNECTION_REFUSED",
  NS_ERROR_NET_RESET: "CONNECTION_RESET",
  NS_ERROR_NET_EMPTY_RESPONSE: "EMPTY_RESPONSE",
  NS_ERROR_NET_PARTIAL_TRANSFER: "CONTENT_LENGTH_MISMATCH",
  NS_ERROR_NET_INTERRUPT: "CONNECTION_CLOSED",
  NS_ERROR_NET_TIMEOUT: "CONNECTION_TIMED_OUT",
  NS_BINDING_ABORTED: "ABORTED",
  NS_ERROR_OFFLINE: "INTERNET_DISCONNECTED",
};

const NETWORK_ERROR = /NS_(?:ERROR|BINDING)_\w+/;

export const toErrorText = (name = ""): string => (ERROR_NAMES[name] ? `net::ERR_${ERROR_NAMES[name]}` : name);

export function readNetworkError(error: Error): string | undefined {
  const name = NETWORK_ERROR.exec(error.message)?.[0];
  return name && toErrorText(name);
}

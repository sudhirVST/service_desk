export function Banner({ message, error }) {
  if (!message) return null;
  return <div className={`rct-banner${error ? ' error' : ''}`}>{message}</div>;
}

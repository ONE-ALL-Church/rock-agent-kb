/** Files that Wrangler puts into the Worker as they are. */
declare module "*.bin" {
  const data: ArrayBuffer;
  export default data;
}
declare module "*.txt" {
  const text: string;
  export default text;
}
declare module "*.json" {
  const value: unknown;
  export default value;
}

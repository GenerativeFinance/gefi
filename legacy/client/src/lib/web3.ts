import { ethers } from "ethers";
import type Web3Modal from "web3modal";

let modal: Web3Modal | undefined;

// Keep the browser-injected provider path. The retired v1 bridge must never
// be selected, including from a previous Web3Modal cached-provider choice.
export async function getWeb3Modal() {
  if (modal) return modal;
  const { default: Modal } = await import("web3modal");
  modal = new Modal({ cacheProvider: false, providerOptions: {} });
  return modal;
}

export async function connectWallet() {
  const instance = await (await getWeb3Modal()).connect();
  const provider = new ethers.BrowserProvider(instance);
  const signer = await provider.getSigner();
  const address = await signer.getAddress();
  return { provider, signer, instance, address };
}

export async function disconnectWallet() {
  await modal?.clearCachedProvider();
}

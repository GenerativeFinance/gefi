import { getWeb3Modal, connectWallet, disconnectWallet } from './web3';

// Mock Web3Modal and dependencies
jest.mock('web3modal', () => {
  return jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue({
      request: jest.fn(),
      on: jest.fn(),
      removeListener: jest.fn(),
    }),
    clearCachedProvider: jest.fn().mockResolvedValue(undefined),
  }));
});

import Web3Modal from 'web3modal';

jest.mock('ethers', () => ({
  ethers: { BrowserProvider: jest.fn().mockImplementation(() => ({
    getSigner: jest.fn().mockResolvedValue({
      getAddress: jest.fn().mockResolvedValue('0x1234567890123456789012345678901234567890'),
      sendTransaction: jest.fn().mockResolvedValue({ 
        hash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890' 
      }),
    }),
  })) },
  parseUnits: jest.fn().mockReturnValue('100000000000000000'), // 0.1 ETH in wei
}));

describe('Web3 Helper Functions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getWeb3Modal', () => {
    it('should create and return a Web3Modal instance', async () => {
      const modal = await getWeb3Modal();
      expect(modal).toBeDefined();
      expect(Web3Modal).toHaveBeenCalledWith({ cacheProvider: false, providerOptions: {} });
    });

    it('should return the same instance on subsequent calls', async () => {
      const modal1 = await getWeb3Modal();
      const modal2 = await getWeb3Modal();
      expect(modal1).toBe(modal2);
    });
  });

  describe('connectWallet', () => {
    it('should connect wallet and return provider, signer, instance, and address', async () => {
      const result = await connectWallet();
      
      expect(result).toHaveProperty('provider');
      expect(result).toHaveProperty('signer');
      expect(result).toHaveProperty('instance');
      expect(result).toHaveProperty('address');
      expect(result.address).toBe('0x1234567890123456789012345678901234567890');
    });
  });

  describe('disconnectWallet', () => {
    it('should disconnect wallet without throwing errors', async () => {
      await expect(disconnectWallet()).resolves.not.toThrow();
    });
  });

});

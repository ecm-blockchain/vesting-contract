# Frontend Integration Guide: ECMcoinVesting Smart Contract (Vue.js)

This guide explains how to integrate the ECMcoinVesting smart contract into a Vue.js frontend. It covers contract deployment, reading vesting data, creating vesting schedules, releasing tokens, revoking schedules, and handling errors, based on the contract and test logic.

---

## 1. Prerequisites
- **Vue.js** project (Vue 3 recommended)
- **ethers.js** (v5 or v6) for blockchain interaction
- **MetaMask** or other Web3 wallet
- ECMcoinVesting contract ABI and deployed address
- ERC20 token ABI (for balance/transfer display)

---

## 2. Setup ethers.js in Vue
Install ethers:
```bash
npm install ethers
```

In your Vue component or a composable:
```js
import { ethers } from 'ethers';

// Connect to MetaMask
const provider = new ethers.providers.Web3Provider(window.ethereum);
await provider.send('eth_requestAccounts', []);
const signer = provider.getSigner();

// ECMcoinVesting contract
const vestingAbi = [/* ... ABI from artifacts ... */];
const vestingAddress = '0x...'; // deployed contract address
const vestingContract = new ethers.Contract(vestingAddress, vestingAbi, signer);

// ERC20 token contract (for balance display)
const tokenAbi = [/* ... ABI ... */];
const tokenAddress = '0x...';
const tokenContract = new ethers.Contract(tokenAddress, tokenAbi, signer);
```

---

## 3. Reading Vesting Data

### a. Get vesting schedules for a user
```js
const userAddress = await signer.getAddress();
const count = await vestingContract.getVestingSchedulesCountByBeneficiary(userAddress);
const schedules = [];
for (let i = 0; i < count; i++) {
  const id = await vestingContract.computeVestingScheduleIdForAddressAndIndex(userAddress, i);
  const schedule = await vestingContract.getVestingSchedule(id);
  schedules.push({ id, ...schedule });
}
```

### b. Get releasable amount
```js
const releasable = await vestingContract.computeReleasableAmount(scheduleId);
```

### c. Get withdrawable amount (for owner)
```js
const withdrawable = await vestingContract.getWithdrawableAmount();
```

---

## 4. Creating a Vesting Schedule (Owner Only)
```js
await vestingContract.createVestingSchedule(
  beneficiaryAddress,
  startTimestamp, // seconds
  cliffSeconds,   // e.g. 6*30*24*3600 for 6 months
  durationSeconds, // e.g. 18*30*24*3600 for 18 months
  revocable,      // true/false
  amount          // in token's smallest unit (e.g. wei)
);
```
- Only the contract owner can call this.
- Handle errors using try/catch and parse custom errors (see below).

---

## 5. Releasing Vested Tokens
```js
await vestingContract.release(scheduleId, amount);
```
- Can be called by the beneficiary or the owner.
- `amount` must be less than or equal to the releasable amount.
- Listen for the `TokensReleased` event for confirmation.

---

## 6. Revoking a Vesting Schedule (Owner Only)
```js
await vestingContract.revoke(scheduleId);
```
- Only possible if the schedule is revocable.
- After revocation, only vested tokens are released to the beneficiary.

---

## 7. Withdrawing Unallocated Tokens (Owner Only)
```js
await vestingContract.withdraw(amount);
```
- Only the owner can withdraw tokens not allocated to vesting.

---

## 8. Handling Custom Errors
The contract uses custom errors for all validation. In ethers.js, catch errors and parse the error reason:
```js
try {
  await vestingContract.createVestingSchedule(...);
} catch (e) {
  if (e.errorName === 'InsufficientTokens') {
    // Show user-friendly message
  } else if (e.errorName === 'ZeroAddressBeneficiary') {
    // ...
  }
  // Handle other custom errors as needed
}
```

Common custom errors:
- `InsufficientTokens`
- `ZeroAddressBeneficiary`
- `DurationMustBePositive`
- `AmountMustBePositive`
- `DurationMustBeGreaterThanCliff`
- `ScheduleNotFound`
- `ScheduleRevoked`
- `NotRevocable`
- `NotEnoughWithdrawableFunds`
- `NotBeneficiaryOrOwner`
- `InsufficientReleasable`

---

## 9. Simulating Vesting (for UI/UX)
- Use the vesting schedule's `start`, `cliff`, `duration`, `amountTotal`, and `released` fields to show a vesting timeline/progress bar.
- Use `computeReleasableAmount` to show how much can be claimed now.
- For team/founders/marketing/grants, display each role's vesting schedule and progress.

---

## 10. Example UI Flows
- **Dashboard:** Show all vesting schedules for the connected user, with progress and claimable amount.
- **Admin Panel:** Allow owner to create new vesting schedules, revoke, or withdraw unallocated tokens.
- **Claim Modal:** Allow user to claim vested tokens, with error handling for insufficient releasable amount.

---

## 11. Testing
- Use the test cases in `test/vesting.spec.ts` as reference for expected contract behavior.
- Use Hardhat's `time.increase` for local testing of vesting over time.

---

## 12. Notes
- All token amounts must use the token's smallest unit (e.g., wei for 18 decimals).
- All time values are in seconds (UNIX timestamp).
- Only the owner can create, revoke, or withdraw.
- Beneficiaries can only release their own vested tokens.

---

## 13. Useful Contract Methods
- `getVestingSchedulesCountByBeneficiary(address)`
- `computeVestingScheduleIdForAddressAndIndex(address, index)`
- `getVestingSchedule(bytes32 id)`
- `computeReleasableAmount(bytes32 id)`
- `release(bytes32 id, uint256 amount)`
- `revoke(bytes32 id)`
- `withdraw(uint256 amount)`
- `getWithdrawableAmount()`

---

For further details, see the contract and test files. Integrate all user actions with proper error handling and UI feedback for best UX.

import { expect } from "chai";
import hre, { ethers } from "hardhat";
import { parseEther, ZeroAddress } from "ethers";
import { mine, mineUpTo, time } from "@nomicfoundation/hardhat-network-helpers";

describe("TokenVesting", function () {
  let Token: any;
  let testToken: any;
  let TokenVesting: any;
  let owner: any;
  let addr1: any;
  let addr2: any;
  let addrs: any;

  beforeEach(async function () {
    await hre.network.provider.send("hardhat_reset");
    [owner, addr1, addr2, ...addrs] = await ethers.getSigners();
    Token = await ethers.getContractFactory("MockERC20");
    TokenVesting = await ethers.getContractFactory("ECMcoinVesting");
    testToken = await Token.deploy("Test Token", "TT", parseEther("1000000"));
  });

  describe("Vesting", function () {
    it("Should assign the total supply of tokens to the owner", async function () {
      const ownerBalance = await testToken.balanceOf(owner.address);
      expect(await testToken.totalSupply()).to.equal(ownerBalance);
    });

    it("Should vest tokens linearly and handle custom errors", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      expect(await tokenVesting.getWithdrawableAmount()).to.equal(parseEther("1000"));

      const baseTime = Math.ceil(Date.now() / 1000); // Use current time in seconds
      const beneficiary = addr1;
      const startTime = baseTime;
      const cliff = 3 * 24 * 3600;
      const duration = 90 * 24 * 3600; // 90 days
      const revocable = true;
      const amount = parseEther("100");

      // create new vesting schedule
      await tokenVesting.createVestingSchedule(
        beneficiary.address,
        startTime,
        cliff,
        duration,
        revocable,
        amount
      );
      expect(await tokenVesting.getVestingSchedulesCount()).to.equal(1);
      expect(await tokenVesting.getVestingSchedulesCountByBeneficiary(beneficiary.address)).to.equal(1);

      const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(beneficiary.address, 0);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);

      const halfTime = duration / 2;
      await time.increase(halfTime);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.closeTo(parseEther("50"), parseEther("1"));


      // Only beneficiary or owner can release
      await expect(tokenVesting.connect(addr2).release(vestingScheduleId, parseEther("100"))).to.be.revertedWithCustomError(tokenVesting, "NotBeneficiaryOrOwner");
      // Cannot release more than vested
      await expect(tokenVesting.connect(beneficiary).release(vestingScheduleId, parseEther("100"))).to.be.revertedWithCustomError(tokenVesting, "InsufficientReleasable");

      // Release 10 tokens
      await expect(tokenVesting.connect(beneficiary).release(vestingScheduleId, parseEther("10")))
        .to.emit(testToken, "Transfer")
        .withArgs(tokenVesting.target, beneficiary.address, parseEther("10"));
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.closeTo(parseEther("40"), parseEther("1"));
      let vestingSchedule = await tokenVesting.getVestingSchedule(vestingScheduleId);
      expect(vestingSchedule.released).to.equal(parseEther("10"));

      // // Simulate time after vesting period
      await time.increase(duration + 1);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(parseEther("90"));


      // Release remaining tokens
      await expect(tokenVesting.connect(beneficiary).release(vestingScheduleId, parseEther("90")))
        .to.emit(testToken, "Transfer")
        .withArgs(tokenVesting.target, beneficiary.address, parseEther("90"));
      await expect(tokenVesting.connect(addr2).release(vestingScheduleId, parseEther("45")))
        .to.revertedWithCustomError(tokenVesting, "NotBeneficiaryOrOwner");
      vestingSchedule = await tokenVesting.getVestingSchedule(vestingScheduleId);
      expect(vestingSchedule.released).to.equal(parseEther("100"));
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);

      // Only owner can revoke
      await expect(tokenVesting.connect(addr2).revoke(vestingScheduleId)).to.be.revertedWithCustomError(tokenVesting, "OwnableUnauthorizedAccount");
      await tokenVesting.revoke(vestingScheduleId);
    });

    it("Should revert with custom errors for invalid vesting schedule creation", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      const now = Math.floor(Date.now() / 1000);
      await expect(tokenVesting.createVestingSchedule(addr1.address, now, 0, 0, false, 1)).to.be.revertedWithCustomError(tokenVesting, "DurationMustBePositive");
      await expect(tokenVesting.createVestingSchedule(addr1.address, now, 0, 1, false, 0)).to.be.revertedWithCustomError(tokenVesting, "AmountMustBePositive");
      await expect(tokenVesting.createVestingSchedule(addr1.address, now, 2, 1, false, 1)).to.be.revertedWithCustomError(tokenVesting, "DurationMustBeGreaterThanCliff");
      await expect(tokenVesting.createVestingSchedule(ZeroAddress, now, 0, 1, false, 1)).to.be.revertedWithCustomError(tokenVesting, "ZeroAddressBeneficiary");
    });

    it("Should not release tokens before cliff", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      const baseTime = Math.ceil(Date.now() / 1000); // Use current time in seconds
      const beneficiary = addr1;
      const startTime = baseTime;
      const cliff = 30 * 24 * 3600;
      const duration = 90 * 24 * 3600;
      const revocable = true;
      const amount = parseEther("100");
      await tokenVesting.createVestingSchedule(beneficiary.address, startTime, cliff, duration, revocable, amount);
      const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(beneficiary.address, 0);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);

      const justBeforeCliff = cliff - 10;
      await time.increase(justBeforeCliff);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);
      await time.increase(200);
      expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.closeTo(parseEther("33"),parseEther("1"));

    });
  });

  describe("Withdraw", function () {
    it("Should not allow non-owners to withdraw tokens", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      await expect(tokenVesting.withdraw(parseEther("500")))
        .to.emit(testToken, "Transfer")
        .withArgs(tokenVesting.target, owner.address, parseEther("500"));
      await expect(tokenVesting.connect(addr1).withdraw(parseEther("100"))).to.be.revertedWithCustomError(tokenVesting, "OwnableUnauthorizedAccount");
      await expect(tokenVesting.connect(addr2).withdraw(parseEther("200"))).to.be.revertedWithCustomError(tokenVesting, "OwnableUnauthorizedAccount");
    });

    it("Should not allow withdrawing more than the available withdrawable amount", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      await expect(tokenVesting.withdraw(parseEther("1500"))).to.be.revertedWithCustomError(tokenVesting, "NotEnoughWithdrawableFunds");
    });

    it("Should emit a Transfer event when withdrawing tokens", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      await expect(tokenVesting.withdraw(parseEther("500")))
        .to.emit(testToken, "Transfer")
        .withArgs(tokenVesting.target, owner.address, parseEther("500"));
    });

    it("Should update the withdrawable amount after withdrawing tokens", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      await tokenVesting.withdraw(parseEther("300"));
      expect(await tokenVesting.getWithdrawableAmount()).to.equal(parseEther("700"));
    });
  });

  describe("Revoke", function () {
    it("Should release vested tokens if revoked", async function () {
      // deploy vesting contract
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      expect((await tokenVesting.getToken()).toString()).to.equal(
        testToken.target
      );
      // send tokens to vesting contract
      await expect(testToken.transfer(tokenVesting.target, parseEther("1000")))
        .to.emit(testToken, "Transfer")
        .withArgs(owner.address, tokenVesting.target, parseEther("1000"));

      const baseTime = Math.ceil(Date.now() / 1000); // Use current time in seconds
      const beneficiary = addr1;
      const startTime = baseTime;
      const cliff = 0;
      const duration = 3 * 24 * 3600;
      const revokable = true;
      const amount = parseEther("100");

      // create new vesting schedule
      await tokenVesting.createVestingSchedule(
        beneficiary.address,
        startTime,
        cliff,
        duration,
        revokable,
        amount
      );

      // compute vesting schedule id
      const vestingScheduleId =
        await tokenVesting.computeVestingScheduleIdForAddressAndIndex(
          beneficiary.address,
          0
        );

      // set time to half the vesting period
      const halfTime = duration / 2;
      await time.increase(halfTime);
      await expect(tokenVesting.revoke(vestingScheduleId))
        .to.emit(testToken, "Transfer")
    });

    it("Should compute vesting schedule index", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      const expectedVestingScheduleId =
        "0xa279197a1d7a4b7398aa0248e95b8fcc6cdfb43220ade05d01add9c5468ea097";
      expect(
        (
          await tokenVesting.computeVestingScheduleIdForAddressAndIndex(
            addr1.address,
            0
          )
        ).toString()
      ).to.equal(expectedVestingScheduleId);
      expect(
        (
          await tokenVesting.computeNextVestingScheduleIdForHolder(
            addr1.address
          )
        ).toString()
      ).to.equal(expectedVestingScheduleId);
    });

    it("Should check input parameters for createVestingSchedule method", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("1000"));
      const time = Date.now();
      await expect(
        tokenVesting.createVestingSchedule(
          addr1.address,
          time,
          0,
          0,
          false,
          1
        )
      ).to.be.revertedWithCustomError(tokenVesting, "DurationMustBePositive");
      await expect(
        tokenVesting.createVestingSchedule(
          addr1.address,
          time,
          0,
          1,
          false,
          0
        )
      ).to.be.revertedWithCustomError(tokenVesting, "AmountMustBePositive");
    });

    it("Should not release tokens before cliff", async function () {
      // deploy vesting contract
      const tokenVesting = await TokenVesting.deploy(testToken.target);

      // send tokens to vesting contract
      await expect(testToken.transfer(tokenVesting.target, parseEther("1000")))
        .to.emit(testToken, "Transfer")
        .withArgs(owner.address, tokenVesting.target, parseEther("1000"));

      const baseTime = Math.ceil(Date.now() / 1000); // Use current time in seconds
      const beneficiary = addr1;
      const startTime = baseTime;
      const cliff = 100; // Set a non-zero cliff duration
      const duration = 1000
      const revokable = true;
      const amount = parseEther("100");

      // create new vesting schedule
      await tokenVesting.createVestingSchedule(
        beneficiary.address,
        startTime,
        cliff,
        duration,
        revokable,
        amount
      );

      // compute vesting schedule id
      const vestingScheduleId =
        await tokenVesting.computeVestingScheduleIdForAddressAndIndex(
          beneficiary.address,
          0
        );

      // check that vested amount is 0 before cliff
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.equal(0);

      // set time to just before the cliff
      const justBeforeCliff = cliff - 10;
      await time.increase(justBeforeCliff);

      // check that vested amount is still 0 just before the cliff
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.equal(0);

      // set time to the cliff
      await time.increase(200);

      // check that vested amount is greater than 0 at the cliff
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.gt(parseEther("25"));
    });

    it("Should vest tokens correctly with a 6-months cliff and 12-months duration", async function () {
      // deploy vesting contract
      const tokenVesting = await TokenVesting.deploy(testToken.target);

      // send tokens to vesting contract
      await expect(testToken.transfer(tokenVesting.target, parseEther("1000")))
        .to.emit(testToken, "Transfer")
        .withArgs(owner.address, tokenVesting.target, parseEther("1000"));

      const baseTime = Math.ceil(Date.now() / 1000); // Use current time in seconds
      const beneficiary = addr1;
      const startTime = baseTime;
      const cliff = 6 * 30 * 24 * 3600; // 6 months in seconds
      const duration = 12 * 30 * 24 * 3600; // 12 months in seconds
      const revokable = true;
      const amount = parseEther("1000");

      // create new vesting schedule
      await tokenVesting.createVestingSchedule(
        beneficiary.address,
        startTime,
        cliff,
        duration,
        revokable,
        amount
      );

      // compute vesting schedule id
      const vestingScheduleId =
        await tokenVesting.computeVestingScheduleIdForAddressAndIndex(
          beneficiary.address,
          0
        );

      // check that vested amount is 0 before cliff
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.equal(0);

      // set time to just before the cliff (5 months)
      const justBeforeCliff = cliff - 2592000;
      await time.increase(justBeforeCliff);

      // check that vested amount is still 0 just before the cliff
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.equal(0);

      // set time to the cliff (6 months)
      await time.increase(2592000+10);

      // set time to halfway through the vesting period (12 months)
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.closeTo(parseEther("500"), parseEther("1"));


      // check that vested amount is greater than 0
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.gt(parseEther("400"));

      // set time to the end of the vesting period (18 months)
      const endOfVesting = 6 * 30 * 24 * 3600 + 10;
      await time.increase(endOfVesting);

      // check that vested amount is equal to the total amount
      expect(
        await tokenVesting.computeReleasableAmount(vestingScheduleId)
      ).to.be.equal(amount);
    });
  });

  describe("Simulate vesting for team, founders, marketing, grants", function () {
    it("Should vest tokens with 6-month cliff and 18-month duration for multiple roles", async function () {
      const tokenVesting = await TokenVesting.deploy(testToken.target);
      await testToken.transfer(tokenVesting.target, parseEther("100000"));

      // Define roles and allocations
      const roles = [
        { name: "team", address: addr1.address, amount: parseEther("20000") },
        { name: "founders", address: addr2.address, amount: parseEther("30000") },
        { name: "marketing", address: addrs[0].address, amount: parseEther("25000") },
        { name: "grants", address: addrs[1].address, amount: parseEther("25000") },
      ];

      const baseTime = Math.ceil(Date.now() / 1000); // arbitrary base timestamp
      const cliff = 60 * 60 * 24 * 30 * 6; // 6 months in seconds
      const duration = 60 * 60 * 24 * 30 * 18; // 18 months in seconds
      const revocable = true;

      // Create vesting schedules for each role
      for (const role of roles) {
        await tokenVesting.createVestingSchedule(
          role.address,
          baseTime,
          cliff,
          duration,
          revocable,
          role.amount
        );
      }

      // Check that no tokens are vested before cliff
      for (let i = 0; i < roles.length; i++) {
        const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(roles[i].address, 0);
        expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);
      }

      // Simulate time at cliff (6 months)
      await time.increase(cliff - 10);
      for (let i = 0; i < roles.length; i++) {
        const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(roles[i].address, 0);
        expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(0);
      }

      // Simulate time at 9 months (halfway through vesting after cliff)
      const threeMonths = 3 * 30 * 24 * 3600;
      await time.increase(threeMonths);
      for (let i = 0; i < roles.length; i++) {
        const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(roles[i].address, 0);
        // 9 months after cliff, so 9/18 = 0.5 of tokens vested
        expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.be.closeTo(roles[i].amount / BigInt(2), parseEther("1"));
      }

      // // Simulate time at end of vesting (18 months)
      await time.increase(3 * threeMonths + 1000);
      for (let i = 0; i < roles.length; i++) {
        const vestingScheduleId = await tokenVesting.computeVestingScheduleIdForAddressAndIndex(roles[i].address, 0);
        expect(await tokenVesting.computeReleasableAmount(vestingScheduleId)).to.equal(roles[i].amount);
      }

    });
  });
});


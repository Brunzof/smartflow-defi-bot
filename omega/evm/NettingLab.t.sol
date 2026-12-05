// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Test-only laboratory. All balances and orders are synthetic.
// No production adapter, private keys, live addresses or deployment script.
contract LabToken {
    address immutable lab;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    constructor() { lab = msg.sender; }
    function mint(address to, uint256 amount) external {
        require(msg.sender == lab, "lab only");
        balanceOf[to] += amount;
    }
    function approve(address spender, uint256 amount) external {
        allowance[msg.sender][spender] = amount;
    }
    function transfer(address to, uint256 amount) external {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
    }
    function transferFrom(address from, address to, uint256 amount) external {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}

contract NettingLab {
    address immutable lab;
    struct Order {
        address maker;
        LabToken sell;
        LabToken buy;
        uint256 sellAmount;
        uint256 buyAmount;
        uint256 deadline;
        bool used;
    }
    Order[] private orders;
    constructor() { lab = msg.sender; }

    function submit(LabToken sell, LabToken buy, uint256 s, uint256 b, uint256 deadline)
        external returns (uint256 id)
    {
        require(address(sell) != address(buy) && s > 0 && b > 0, "invalid order");
        id = orders.length;
        orders.push(Order(msg.sender,sell,buy,s,b,deadline,false));
    }
    function used(uint256 id) external view returns (bool) { return orders[id].used; }

    // Only the test harness can call this experiment. No production authorization model.
    function settle(uint256[] calldata ids, LabToken surplus, uint256 minSurplus) external {
        require(msg.sender == lab, "lab only");
        require(ids.length >= 2 && ids.length <= 3 && minSurplus > 0, "invalid batch");
        // No preexisting inventory may fund the batch.
        for (uint256 i; i < ids.length; ++i) {
            Order storage o = orders[ids[i]];
            require(!o.used && o.deadline > block.timestamp, "inactive");
            require(o.sell.balanceOf(address(this)) == 0 && o.buy.balanceOf(address(this)) == 0, "inventory");
            for (uint256 j; j < i; ++j) require(ids[j] != ids[i], "duplicate");
        }
        require(surplus.balanceOf(address(this)) == 0, "surplus inventory");
        // All authorized inputs arrive before outputs. EVM reverts both phases on failure.
        for (uint256 i; i < ids.length; ++i) {
            Order storage o = orders[ids[i]];
            o.used = true;
            o.sell.transferFrom(o.maker,address(this),o.sellAmount);
        }
        for (uint256 i; i < ids.length; ++i) {
            Order storage o = orders[ids[i]];
            o.buy.transfer(o.maker,o.buyAmount);
        }
        require(surplus.balanceOf(address(this)) >= minSurplus, "insufficient surplus");
    }
}

contract LabMaker {
    function place(NettingLab e,LabToken sell,LabToken buy,uint256 s,uint256 b,uint256 deadline,uint256 approved) external returns(uint256){
        sell.approve(address(e),approved);
        return e.submit(sell,buy,s,b,deadline);
    }
}

contract NettingLabTest {
    LabToken a; LabToken b; LabToken c;
    NettingLab e;
    LabMaker x; LabMaker y; LabMaker z;
    uint256[] ids;

    function setUp() public {
        a=new LabToken(); b=new LabToken(); c=new LabToken();
        e=new NettingLab(); x=new LabMaker(); y=new LabMaker(); z=new LabMaker();
        a.mint(address(x),10000); b.mint(address(y),300); c.mint(address(z),9970);
    }
    function place(uint256 finalOutput,uint256 lastApproval,uint256 lastDeadline) internal {
        ids.push(x.place(e,a,b,10000,300,type(uint256).max,10000));
        ids.push(y.place(e,b,c,300,9970,type(uint256).max,300));
        ids.push(z.place(e,c,a,9970,finalOutput,lastDeadline,lastApproval));
    }
    function requireInitial() internal view {
        require(a.balanceOf(address(x))==10000 && b.balanceOf(address(y))==300 && c.balanceOf(address(z))==9970,"maker inputs");
        require(b.balanceOf(address(x))==0 && c.balanceOf(address(y))==0 && a.balanceOf(address(z))==0,"maker outputs");
        require(a.balanceOf(address(e))==0 && b.balanceOf(address(e))==0 && c.balanceOf(address(e))==0,"engine inventory");
        for(uint256 i;i<ids.length;++i) require(!e.used(ids[i]),"nonce rollback");
    }
    function attempt(uint256 minimum) internal returns(bool ok) {
        (ok,)=address(e).call(abi.encodeCall(e.settle,(ids,a,minimum)));
    }
    function testZeroInventoryThreeOrderSettlement() public {
        place(9950,9970,type(uint256).max);
        requireInitial();
        require(attempt(50),"settlement failed");
        require(b.balanceOf(address(x))==300 && c.balanceOf(address(y))==9970 && a.balanceOf(address(z))==9950,"outputs");
        require(a.balanceOf(address(e))==50 && b.balanceOf(address(e))==0 && c.balanceOf(address(e))==0,"residual");
        require(a.balanceOf(address(x))==0 && b.balanceOf(address(y))==0 && c.balanceOf(address(z))==0,"inputs");
        for(uint256 i;i<ids.length;++i) require(e.used(ids[i]),"consumed");
    }
    function testDeficitRevertsEntireBatch() public {
        place(10001,9970,type(uint256).max);
        require(!attempt(1),"unexpected success"); requireInitial();
        require(a.allowance(address(x),address(e))==10000 && b.allowance(address(y),address(e))==300 && c.allowance(address(z),address(e))==9970,"allowance rollback");
    }
    function testLateInputFailureRollsBackEarlierInputs() public {
        place(9950,9969,type(uint256).max);
        require(!attempt(1),"unexpected success"); requireInitial();
        require(a.allowance(address(x),address(e))==10000 && b.allowance(address(y),address(e))==300 && c.allowance(address(z),address(e))==9969,"allowance rollback");
    }
    function testMinimumSurplusFailureRollsBackOutputs() public {
        place(9950,9970,type(uint256).max);
        require(!attempt(51),"unexpected success"); requireInitial();
    }
    function testZeroSurplusRejected() public {
        place(10000,9970,type(uint256).max);
        require(!attempt(1),"unexpected success"); requireInitial();
    }
    function testExpiredOrderRejected() public {
        place(9950,9970,0);
        require(!attempt(1),"unexpected success"); requireInitial();
    }
    function testDuplicateOrderRejected() public {
        place(9950,9970,type(uint256).max); ids[2]=ids[0];
        require(!attempt(1),"unexpected success"); requireInitial();
    }
    function testReplayRejected() public {
        place(9950,9970,type(uint256).max); require(attempt(50),"first failed");
        require(!attempt(50),"replay"); require(a.balanceOf(address(e))==50,"residual changed");
    }
    function testExistingInventoryRejected() public {
        place(9950,9970,type(uint256).max); a.mint(address(e),1);
        require(!attempt(50),"inventory used"); require(a.balanceOf(address(e))==1 && a.balanceOf(address(x))==10000,"state changed");
    }
    function testFuzzSurplusConservation(uint256 seed) public {
        uint256 residual=1+seed%9999;
        place(10000-residual,9970,type(uint256).max);
        requireInitial(); require(attempt(residual),"settlement");
        require(a.balanceOf(address(e))==residual && a.balanceOf(address(z))==10000-residual,"conservation");
        require(b.balanceOf(address(x))==300 && c.balanceOf(address(y))==9970,"outputs");
    }
}

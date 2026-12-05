// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
// Local fork test only. No deployment script, wallet, signing or broadcasting.
struct OrderInfo {address reactor; address swapper; uint256 nonce; uint256 deadline; address additionalValidationContract; bytes additionalValidationData;}
struct InputToken {address token; uint256 amount; uint256 maxAmount;}
struct OutputToken {address token; uint256 amount; address recipient;}
struct ResolvedOrder {OrderInfo info; InputToken input; OutputToken[] outputs; bytes sig; bytes32 hash;}
struct SignedOrder {bytes order; bytes sig;}
interface Reactor {function executeBatchWithCallback(SignedOrder[] calldata orders,bytes calldata callbackData) external payable;}
interface ERC20Read {function balanceOf(address) external view returns(uint256); function allowance(address,address) external view returns(uint256);}
interface VmFork {
 function envString(string calldata) external returns(string memory);
 function readFile(string calldata) external view returns(string memory);
 function parseJsonUint(string calldata,string calldata) external pure returns(uint256);
 function parseJsonBytes(string calldata,string calldata) external pure returns(bytes memory);
 function parseJsonAddressArray(string calldata,string calldata) external pure returns(address[] memory);
 function createSelectFork(string calldata,uint256) external returns(uint256);
}
contract ForkOnlyFiller {
 address private immutable tester;
 address private immutable reactor;
 address[] private tokens;
 bool private active;
 bool private called;
 constructor(address r,address[] memory t){
  tester=msg.sender;reactor=r;require(t.length>=2&&t.length<=12,"token count");
  for(uint256 i;i<t.length;++i){require(t[i]!=address(0)&&t[i].code.length>0,"ERC20 only");for(uint256 j;j<i;++j)require(t[j]!=t[i],"duplicate token");tokens.push(t[i]);}
 }
 function index(address token) private view returns(uint256){for(uint256 i;i<tokens.length;++i)if(tokens[i]==token)return i;revert("unlisted token");}
 function run(SignedOrder[] calldata orders) external returns(uint256 positiveTokens){
  require(msg.sender==tester&&!active&&!called&&orders.length>=2&&orders.length<=3,"test only");
  require(address(this).balance==0,"native inventory");
  for(uint256 i;i<tokens.length;++i)require(ERC20Read(tokens[i]).balanceOf(address(this))==0&&ERC20Read(tokens[i]).allowance(address(this),reactor)==0,"existing inventory");
  active=true;Reactor(reactor).executeBatchWithCallback(orders,"");active=false;require(called,"no callback");
  for(uint256 i;i<tokens.length;++i){require(ERC20Read(tokens[i]).allowance(address(this),reactor)==0,"remaining allowance");if(ERC20Read(tokens[i]).balanceOf(address(this))>0)positiveTokens++;}
  require(positiveTokens>0&&address(this).balance==0,"no ERC20 residual");
 }
 function reactorCallback(ResolvedOrder[] calldata orders,bytes calldata) external{
  require(msg.sender==reactor&&active&&!called,"callback authentication");called=true;
  uint256[] memory owed=new uint256[](tokens.length);
  for(uint256 i;i<orders.length;++i){
   require(orders[i].info.reactor==reactor&&orders[i].info.additionalValidationContract==address(0),"unsupported order");
   index(orders[i].input.token);
   for(uint256 j;j<orders[i].outputs.length;++j){
    OutputToken calldata o=orders[i].outputs[j];
    require(o.recipient!=address(this)&&o.recipient!=reactor&&o.recipient!=address(0),"unsupported recipient");
    owed[index(o.token)]+=o.amount;
   }
  }
  for(uint256 i;i<tokens.length;++i){
   if(owed[i]==0)continue;
   require(ERC20Read(tokens[i]).balanceOf(address(this))>=owed[i],"unfunded output");
   (bool ok,bytes memory result)=tokens[i].call(abi.encodeWithSignature("approve(address,uint256)",reactor,owed[i]));
   require(ok&&(result.length==0||(result.length==32&&abi.decode(result,(bool)))),"approval failed");
   require(ERC20Read(tokens[i]).allowance(address(this),reactor)==owed[i],"approval mismatch");
  }
 }
}
contract UniswapXForkCandidateTest {
 VmFork private constant vm=VmFork(address(uint160(uint256(keccak256("hevm cheat code")))));
 address private constant REACTOR=address(bytes20(hex"00000011f84b9aa48e5f8aa8b9897600006289be"));
 function testCurrentCandidateLocalOnly() external {
  string memory data=vm.readFile(vm.envString("OMEGA_CASE_PATH"));
  uint256 height=vm.parseJsonUint(data,".block");
  vm.createSelectFork("https://ethereum-rpc.publicnode.com",height);
  require(block.chainid==1&&block.number==height&&REACTOR.code.length>0,"wrong fork");
  uint256 count=vm.parseJsonUint(data,".count");require(count>=2&&count<=3,"invalid count");
  SignedOrder[] memory orders=new SignedOrder[](count);
  orders[0]=SignedOrder(vm.parseJsonBytes(data,".order0"),vm.parseJsonBytes(data,".signature0"));
  orders[1]=SignedOrder(vm.parseJsonBytes(data,".order1"),vm.parseJsonBytes(data,".signature1"));
  if(count==3)orders[2]=SignedOrder(vm.parseJsonBytes(data,".order2"),vm.parseJsonBytes(data,".signature2"));
  ForkOnlyFiller lab=new ForkOnlyFiller(REACTOR,vm.parseJsonAddressArray(data,".tokens"));
  require(lab.run(orders)>0,"no positive residual");
 }
}

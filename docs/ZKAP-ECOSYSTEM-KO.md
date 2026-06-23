# ZKAP 오픈소스 에코시스템 가이드

> Zero-Knowledge Authentication Protocol — 영지식증명 기반 소셜 로그인 인증 프로토콜

---

## 1. 프로젝트 소개

### ZKAP이란?

ZKAP(Zero-Knowledge Authentication Protocol)은 **Google, Kakao 등 OAuth 소셜 로그인을 영지식증명(ZK proof)으로 검증**하여 블록체인 지갑을 안전하게 관리하는 프로토콜입니다.

기존 블록체인 지갑의 문제:
- 시드 구문(seed phrase)을 분실하면 자산을 영구적으로 잃음
- 개인키 관리가 일반 사용자에게 너무 어려움

ZKAP의 해결 방식:
- **Google 로그인**으로 지갑을 생성하고 복구
- OAuth JWT 토큰의 유효성을 **영지식증명으로 온체인에서 검증**
- 사용자의 이메일, 이름 등 개인정보는 **블록체인에 공개되지 않음**

### 핵심 기술 조합

| 기술 | 역할 |
|------|------|
| **ERC-4337 Account Abstraction** | 스마트 컨트랙트 기반 지갑 (EOA 대신 프로그래밍 가능한 계정) |
| **Groth16 ZK-SNARK** | OAuth JWT를 프라이버시 보호하며 검증하는 영지식증명 |
| **BN254 Curve** | ZK 증명에 사용되는 타원곡선 (EVM 프리컴파일 지원) |
| **Poseidon Hash** | ZK-friendly 해시 함수 (서킷 내부에서 효율적) |

### 듀얼키 시스템

ZKAP 지갑은 두 종류의 키를 가집니다:

```
┌──────────────────────────────────────────┐
│              ZkapAccount                 │
│                                          │
│  ┌─────────────────┐  ┌───────────────┐  │
│  │   Master Key    │  │    TX Key     │  │
│  │  (ZkOAuth)      │  │ (AddressKey)  │  │
│  │                 │  │               │  │
│  │ - 계정 복구     │  │ - 일상 전송   │  │
│  │ - 키 업데이트   │  │ - NFT 전송    │  │
│  │ - 업그레이드    │  │ - DeFi 실행   │  │
│  │                 │  │               │  │
│  │ ZK proof 필요   │  │ ECDSA 서명    │  │
│  └─────────────────┘  └───────────────┘  │
└──────────────────────────────────────────┘
```

- **Master Key (ZkOAuth RS256)**: Google OAuth ZK 증명으로 서명. 계정 소유권, 키 업데이트, 복구에 사용.
- **TX Key (AddressKey)**: 일반 ECDSA 서명. 일상적인 트랜잭션에 사용.

---

## 2. 오픈소스 저장소 목록

| 저장소 | URL | 설명 | 주요 기술 |
|--------|-----|------|-----------|
| **zkap-circuit** | [snp-labs/zkap-circuit](https://github.com/snp-labs/zkap-circuit) | ZK 서킷 소스 코드 | Rust, arkworks, Groth16, BN254 |
| **zkap-contracts** | [baerae-zkap/zkap-contracts](https://github.com/baerae-zkap/zkap-contracts) | 스마트 컨트랙트 | Solidity 0.8.34, Hardhat, ERC-4337 |
| **zkap-zkp-quickstart** | [baerae-zkap/zkap-zkp-quickstart](https://github.com/baerae-zkap/zkap-zkp-quickstart) | 전체 과정 가이드 | TypeScript, Shell scripts |

### 2.1 snp-labs/zkap-circuit

OAuth JWT의 RSA-2048 서명을 영지식으로 검증하는 Groth16 서킷입니다.

**구조:**
```
zkap-circuit/
├── crates/
│   ├── circuit/     # R1CS 서킷 정의 (constraint system)
│   ├── gadget/      # arkworks 가젯 (RSA, Poseidon, Merkle 등)
│   ├── service/     # 증명 생성/검증 서비스 로직
│   ├── cli/         # CLI 바이너리 (generate_setup, generate_hash)
│   └── ark-utils/   # arkworks 유틸리티
├── Cargo.toml       # Rust 워크스페이스
└── example.json     # 서킷 파라미터 예시
```

**CLI 바이너리:**

| 바이너리 | 명령어 | 설명 |
|----------|--------|------|
| `generate_setup` | `cargo run -p zkap-cli --release --bin generate_setup -- --output <dir> --config <json> --circuit-id <id> --witness-gen-wasm <wasm>` | manifest 기반 CRS 번들(`pk.bin`, `vk.bin`, `pvk.bin`) + `witness_gen.wasm`(서명된 manifest 아티팩트가 아닌 별도 배포 파일) + Groth16Verifier.sol 생성 |
| `generate_witness_gen_sidecar` | `cargo run -p zkap-cli --release --bin generate_witness_gen_sidecar -- --witness-gen-wasm <wasm> --version <v> --bundle <bundleDir> --circuit-id <id> --output <bundleDir>/witness_gen.json` | `witness_gen.wasm`의 `witness_gen.json` 사이드카(sha256 + compatible_ar1cs_blake3 + version) 생성 |
| `generate_hash` | `cargo run -p zkap-cli --release --bin generate_hash -- --config <json> aud --values "..."` | Audience/Leaf 해시 생성 |

**서킷 파라미터 (런타임 단일 소스: `repos/zkap-circuit-output/config.json`):**
```json
{
  "n": 1,                        // 크레덴셜 슬롯 수
  "k": 1,                        // 임계값 (k-of-n)
  "tree_height": 15,             // SDK 머클 경로 길이 (컨트랙트 depth = tree_height + 1 = 16)
  "max_jwt_b64_len": 1024,       // JWT 최대 길이
  "max_payload_b64_len": 896,    // JWT 페이로드 최대 길이
  "max_aud_len": 155,            // aud 클레임 최대 길이
  "max_exp_len": 20,             // exp 클레임 최대 길이
  "max_iss_len": 93,             // iss 클레임 최대 길이
  "max_nonce_len": 93,           // nonce 클레임 최대 길이
  "max_sub_len": 93,             // sub 클레임 최대 길이
  "num_audience_limit": 5,       // 허용 audience 수
  "claims": ["aud", "exp", "iss", "nonce", "sub"],
  "forbidden_string": "forbidden"
}
```

- **n=1, k=1** (1-of-1): OAuth 슬롯 1개와 유효한 증명 1개 필요
- 다른 서킷 shape을 staging/build하면 quickstart는 스테이징된 `repos/zkap-circuit-output/config.json`의 `n/k`를 읽습니다.

### 2.2 baerae-zkap/zkap-contracts

ERC-4337 기반 AA 지갑 + ZK 증명 검증 스마트 컨트랙트입니다.

**주요 컨트랙트:**

| 컨트랙트 | 파일 | 역할 |
|----------|------|------|
| **ZkapAccount** | `ZkapAccount.sol` | 듀얼키 AA 지갑. initialize(), execute(), updateTxKey(), updateMasterKey() |
| **ZkapAccountFactory** | `ZkapAccountFactory.sol` | CREATE2 기반 결정적 지갑 배포. createAccount(salt, masterKey, txKey) |
| **AccountKeyZkOAuthRS256Verifier** | `AccountKeyZkOAuthRS256Verifier.sol` | ZK proof 온체인 검증. Groth16 pairing check 수행 |
| **AccountKeyAddress** | `AccountKeyAddress.sol` | ECDSA 서명 검증. 일반 EOA 주소 기반 |
| **PoseidonMerkleTreeDirectory** | `PoseidonMerkleTreeDirectory.sol` | 온체인 Poseidon 머클 트리. OAuth 제공자 RSA 키 관리 |
| **Groth16Verifier** | `Groth16Verifier.sol` | Groth16 증명 검증 라이브러리 (서킷 빌드 시 생성) |
| **PoseidonHashLib** | `PoseidonHash.sol` | Poseidon 해시 라이브러리 |
| **ZkapPaymaster** | `ZkapPaymaster.sol` | ERC-4337 가스비 대납 |
| **ZkapTimelockController** | `ZkapTimelockController.sol` | 머클 트리 업데이트 타임락 거버넌스 |

**배포 시 라이브러리 링킹:**
```
AccountKeyZkOAuthRS256Verifier ─→ Groth16Verifier (증명 검증)
                                ─→ PoseidonHashLib (해시 계산)
PoseidonMerkleTreeDirectory    ─→ PoseidonHashLib (트리 해시)
```

**싱글톤 패턴:** 키 컨트랙트(AccountKeyAddress, AccountKeyZkOAuthRS256Verifier)는 한 번 배포되고, 모든 지갑이 같은 로직 컨트랙트를 공유합니다. 각 지갑의 키 데이터는 로직 컨트랙트의 매핑에 독립적으로 저장됩니다.

### 2.3 baerae-zkap/zkap-zkp-quickstart

서킷 빌드부터 ZK proof 검증까지 전 과정을 따라할 수 있는 퀵스타트 가이드입니다.

**구조:**
```
zkap-zkp-quickstart/
├── scripts/          # 셸 스크립트 (셋업, 빌드, 배포 자동화)
├── src/
│   ├── config/       # 서킷 설정, 컨트랙트 주소, 환경변수
│   ├── deploy/       # 배포 스크립트 (Hardhat run)
│   ├── oauth/        # Google OAuth 콜백 서버
│   ├── steps/        # 단계별 실행 스크립트 (01~07)
│   └── utils/        # 키 인코딩, UserOp 빌더
└── docs/             # 단계별 문서 (00~09)
```

---

## 3. NPM 패키지 목록

| 패키지 | 버전 | 설명 | 플랫폼 |
|--------|------|------|--------|
| **@baerae/zkap-zkp** | 0.1.8 | ZK 증명 생성 SDK (파사드) | macOS, Linux x86_64 |
| **@baerae/zkap-zkp-node** | 0.1.8 | `@baerae/zkap-zkp`의 Node.js 네이티브 바인딩 — Node 환경에서는 항상 `@baerae/zkap-zkp`와 함께 설치 (React Native는 별도의 RN 바인딩 패키지 사용) | macOS, Linux x86_64 |
| **@baerae/zkap-aa** | 0.1.4 | Account Abstraction SDK | 모든 플랫폼 |

### 3.1 @baerae/zkap-zkp

Rust로 작성된 ZK 증명 SDK입니다. NAPI 네이티브 바인딩을 통해 Node.js에서 호출합니다.

> **Windows는 지원하지 않습니다.** macOS (Intel/Apple Silicon) 또는 Linux x86_64에서만 동작합니다.

**주요 함수:**

| 함수 | 입력 | 출력 | 설명 |
|------|------|------|------|
| `generateHash(messages)` | `string[]` | `Promise<string>` | Poseidon 해시 계산 |
| `generateAnchor(config, secrets)` | `CircuitConfig, Secret[]` | `Promise<{ evaluations: string[] }>` | 앵커 다항식 평가값 생성 |
| `generateAudHash(config, audList)` | `CircuitConfig, string[]` | `Promise<{ audHashes: string[], hAudList: string }>` | Audience 해시 + 통합 해시 |
| `generateLeafHash(config, iss, pkB64)` | `CircuitConfig, string, string` | `Promise<string>` | 머클 트리 리프 해시 |
| `prove(config, request)` | `CircuitConfig, ProofRequest` | `Promise<ProofOutput>` | Groth16 증명 생성 (~40초) |

**ProofRequest 구조:**
```typescript
interface ProofRequest {
  manifestDir: string;         // manifest 기반 setup bundle 경로
  credentials: Array<{
    jwt: string;
    rsaModulusB64: string;
    merklePath: string[];
    merkleLeafIdx: number;
  }>;
  merkleRoot: string;          // 머클 루트
  anchor: string[];            // 앵커 평가값 (hanchor 제외)
  hSignUserOp: string;         // UserOp 해시
  random: string;              // 31바이트 랜덤 블라인딩
}
```

**ProofOutput 구조:**
```typescript
interface ProofOutput {
  proofs: string[][];          // Groth16 증명 배열 [ax, ay, bx_c1, bx_c0, by_c1, by_c0, cx, cy]
  sharedInputs: string[];     // 공유 공개 입력 [hanchor, h_ctx, root, h_sign_userop, lhs, h_aud_list]
  jwtExpList: string[];        // JWT 만료 시간 (증명별)
  partialRhsList: string[];   // Partial RHS (증명별)
}
```

### 3.2 @baerae/zkap-aa

Account Abstraction SDK입니다. 컨트랙트 ABI, 키 빌더, 서명자 유틸리티를 제공합니다.

**주요 export:**
- `AccountKeyBuilder`: 키 인코딩 빌더
- `PrimitiveAccountKeyTypes`: 키 타입 상수 (keyAddress, keyZkOAuthRS256 등)
- `ZkapBuilder`: UserOp 빌더
- `PasskeySigner`, `ZkOAuthSigner`: 서명 유틸리티
- 컨트랙트 ABI: `ZkapAccountABI`, `ZkapAccountFactoryABI`, `EntryPointABI`

---

## 4. 전체 과정 A-Z

### 아키텍처 흐름도

```
[사용자]
   │
   ▼
[Google OAuth 로그인] ──→ JWT (id_token + nonce)
   │
   ▼
[ZK 증명 생성] ◄── manifest 기반 bundle
   │  prove(config, { manifestDir, credentials, merkleRoot, anchor, ... })
   │  ~40초 소요
   ▼
[Groth16 Proof] ──→ sharedInputs + proofs
   │
   ▼
[UserOp 서명] ──→ abi.encode(keyIndex, zkSignature)
   │
   ▼
[EntryPoint.handleOps()] ──→ ZkapAccount._validateSignature()
   │                              │
   │                              ▼
   │                    [AccountKeyZkOAuthRS256Verifier.validate()]
   │                              │
   │                              ▼
   │                    [Groth16Verifier._verify(inputs, proof)]
   │                              │
   │                              ▼
   │                    [EVM Precompile: ALT_BN128_PAIRING]
   │
   ▼
[트랜잭션 실행] ✓
```

---

### Step 0: 사전 준비

**플랫폼 요구사항:**
- macOS (Intel x86_64 또는 Apple Silicon arm64)
- Linux x86_64 (GNU 또는 musl)
- **Windows는 지원하지 않습니다** (`@baerae/zkap-zkp` 네이티브 바인딩 미지원)

**필수 도구:**
```bash
node --version    # >= 18.0.0
npm --version     # >= 8.0.0
git --version     # 아무 버전
```

**서킷 소스 빌드 시 추가 필요:**
```bash
rustc --version   # stable
cargo --version
# 16GB+ RAM, ~60분 빌드 시간
```

---

### Step 1: 서킷 빌드

ZK 서킷을 빌드하여 manifest 기반 setup bundle과 온체인 검증 컨트랙트(Groth16Verifier.sol)를 생성합니다.

```bash
# 1. 서킷 레포 클론
git clone https://github.com/snp-labs/zkap-circuit
cd zkap-circuit

# 2. setup bundle 생성 (증명키 + 검증키 + Solidity 검증 컨트랙트)
mkdir -p ../zkap-circuit-output
cargo run -p zkap-cli --release \
  --bin generate_setup \
  -- --output ../zkap-circuit-output --config ./configs/release/1-of-1.json \
     --circuit-id zkap-quickstart --witness-gen-wasm stage-wasm/witness_gen.wasm
# --witness-gen-wasm 옵션은 witness_gen.wasm을 일반 파일(서명된 manifest 아티팩트 아님)로 기록합니다.
# --config에 3-of-3.json 또는 사용자 정의 config 파일을 전달할 수 있습니다.

# witness_gen.json 사이드카 생성 (sha256 + compatible_ar1cs_blake3 + version)
cargo run -p zkap-cli --release \
  --bin generate_witness_gen_sidecar \
  -- --witness-gen-wasm ../zkap-circuit-output/witness_gen.wasm \
     --version <버전> --bundle ../zkap-circuit-output \
     --circuit-id zkap-quickstart --output ../zkap-circuit-output/witness_gen.json
```

**출력물:**

| 파일 | 크기 | 용도 |
|------|------|------|
| `manifest.json` | 작음 | setup bundle과 소스 서킷 커밋을 설명하는 manifest |
| `pk.bin` | 큼 | 증명키 — prove() 함수에서 사용 |
| `vk.bin` | 작음 | 검증키 |
| `pvk.bin` | 작음 | 준비된 검증키 (최적화) |
| `witness_gen.wasm` | 중간 | witness generator — 별도 배포되는 일반 파일 (서명된 manifest 아티팩트 아님); `witness_gen.json` 사이드카로 검증 |
| `witness_gen.json` | 작음 | `witness_gen.wasm` 사이드카: `{ "version", "sha256", "compatible_ar1cs_blake3", "circuit_id" }`. 증명 전 fail-closed 방식으로 검증. |
| `Groth16Verifier.sol` | ~8KB | 온체인 Groth16 증명 검증 Solidity 라이브러리 |

> **중요:** manifest 기반 CRS 번들(`manifest.json`, `pk.bin`, `vk.bin`, `pvk.bin`)과 `Groth16Verifier.sol`은 반드시 **같은 trusted setup**에서 나와야 합니다. 서로 다른 빌드의 파일을 섞으면 모든 증명이 검증에 실패합니다. `witness_gen.wasm`은 서명된 번들과 별도로 배포되며 `witness_gen.json` 사이드카(`sha256` + `compatible_ar1cs_blake3`)를 통해 독립적으로 검증됩니다.

---

### Step 2: 컨트랙트 셋업

```bash
# 1. 컨트랙트 레포 클론
git clone https://github.com/baerae-zkap/zkap-contracts
cd zkap-contracts

# 2. 서킷 빌드에서 생성된 Groth16Verifier.sol 교체
cp ../zkap-circuit-output/Groth16Verifier.sol contracts/Utils/Groth16Verifier.sol

# 3. 의존성 설치 + 컴파일
npm install
npx hardhat compile
```

> `hardhat.config.ts`는 `process.env`와 fallback 기본값을 사용합니다. 별도의 `npx hardhat vars set`이 불필요합니다.

---

### Step 3: 컨트랙트 배포

**로컬 Hardhat 노드 시작:**
```bash
npx hardhat node
# chainId: 8216, 20개 계정 (각 10000 ETH)
```

**배포 순서:**

```
1. EntryPoint                    ← ERC-4337 싱글톤
2. PoseidonHashLib               ← Poseidon 해시 라이브러리
3. Groth16Verifier               ← 증명 검증 라이브러리 (full path 필요)
4. PoseidonMerkleTreeDirectory   ← 머클 트리 (PoseidonHashLib 링킹, depth=16)
5. AccountKeyZkOAuthRS256Verifier ← ZK 검증기 (Groth16Verifier + PoseidonHashLib 링킹)
6. AccountKeyAddress             ← ECDSA 검증기
7. ZkapAccountFactory            ← 지갑 팩토리 (EntryPoint 주소)
```

**라이브러리 링킹 코드 예시:**
```typescript
import { ethers } from "hardhat";

const PoseidonHashLib = await ethers.deployContract("PoseidonHashLib");
const Groth16Verifier = await ethers.deployContract(
  "contracts/Utils/Groth16Verifier.sol:Groth16Verifier"  // full path 필수
);

// PoseidonMerkleTreeDirectory는 PoseidonHashLib 링킹 필요
const MerkleTreeFactory = await ethers.getContractFactory(
  "PoseidonMerkleTreeDirectory",
  { libraries: { PoseidonHashLib: PoseidonHashLib.target } }
);
const merkleTree = await MerkleTreeFactory.deploy(16);  // depth = tree_height + 1

// AccountKeyZkOAuthRS256Verifier는 두 라이브러리 모두 링킹
const ZkVerifierFactory = await ethers.getContractFactory(
  "AccountKeyZkOAuthRS256Verifier",
  { libraries: {
      Groth16Verifier: Groth16Verifier.target,
      PoseidonHashLib: PoseidonHashLib.target
  }}
);
const zkVerifier = await ZkVerifierFactory.deploy();
```

---

### Step 4: Google OAuth 설정

1. [Google Cloud Console](https://console.cloud.google.com) 접속
2. 새 프로젝트 생성 (또는 기존 프로젝트 선택)
3. **APIs & Services → OAuth 동의 화면**
   - 유형: 외부(External)
   - 앱 이름, 사용자 지원 이메일 입력
   - 범위 추가: `openid`, `email`, `profile`
   - 테스트 사용자에 본인 이메일 추가
4. **사용자 인증 정보 → OAuth 2.0 클라이언트 ID 만들기**
   - 유형: 웹 애플리케이션
   - 승인된 리디렉션 URI: `http://localhost:3002/callback`
5. **Client ID**와 **Client Secret** 복사

> **핵심 개념:** Client ID = JWT의 `aud` 클레임. 이 값이 `generateAudHash()`로 Poseidon 해시되어 `hAudList`가 됩니다. 온체인 검증 시 증명의 `h_aud_list`와 등록된 `hAudList`가 일치해야 합니다.

---

### Step 5: 해시 생성 + 머클 트리 셋업

**5.1 Audience 해시 생성:**
```typescript
import { generateAudHash } from "@baerae/zkap-zkp";

// raw 값을 넘깁니다. JSON-style 큰따옴표를 직접 추가하지 마세요.
const { audHashes, hAudList } = await generateAudHash(config, ["<CLIENT_ID>"]);
```

**5.2 머클 트리 리프 삽입:**
```typescript
// leafHash = Poseidon(padded_iss + formatted_rsaN)
const leafHash = await generateLeafHash(config, "https://accounts.google.com", rsaModulusBase64);

// pubkeyHash는 SHA256 사용 (Poseidon 아님!)
const pubkeyHash = ethers.sha256(ethers.toUtf8Bytes(rsaModulusHex));

// 머클 트리 삽입 (onlyOwner)
await merkleTree.insertCm(leafHash, pubkeyHash);

// 머클 경로 조회
const leafIndex = await merkleTree.getLeafIndex(leafHash);
const root = await merkleTree.getRoot();
const merklePath = await merkleTree.getMerklePath(leafIndex);
```

---

### Step 6: 앵커 생성

앵커는 사용자의 OAuth 신원(sub, iss, aud)을 지갑에 암호학적으로 바인딩하는 다항식 평가값입니다.

```typescript
import { generateAnchor } from "@baerae/zkap-zkp";

// raw claim 값을 넘깁니다. JSON-style 큰따옴표를 직접 추가하지 마세요.
const secret = {
  sub: "user_google_sub",
  iss: "https://accounts.google.com",
  aud: "client_id"
};

// n개의 secrets 필요 (기본 quickstart bundle은 1-of-1)
const secrets = Array(config.n).fill(secret);
const { evaluations } = await generateAnchor(config, secrets);
```

> **컨트랙트에서 hanchor 계산:** `register()` 함수가 anchor 배열을 받아 Poseidon hash chain으로 `hanchor`를 온체인에서 계산합니다. 별도로 hanchor를 전달할 필요가 없습니다.

---

### Step 7: 지갑 생성

**키 인코딩 (raw ABI):**
```typescript
const { ethers } = require("ethers");
const abiCoder = ethers.AbiCoder.defaultAbiCoder();

// ZkOAuth Master Key
const innerEncoded = abiCoder.encode(
  ["uint256", "uint256", "uint256", "uint256[]"],
  [6, 3, hAudList, anchorEvaluations]
);
const masterInitData = abiCoder.encode(
  ["bytes", "address"],
  [innerEncoded, merkleTreeAddress]
);
const encodedMasterKey = abiCoder.encode(
  ["uint8", "address[]", "bytes[]", "uint8[]"],
  [1, [zkVerifierAddress], [masterInitData], [1]]  // threshold=1
);

// AddressKey TX Key
const txInitData = abiCoder.encode(["address"], [txSignerAddress]);
const encodedTxKey = abiCoder.encode(
  ["uint8", "address[]", "bytes[]", "uint8[]"],
  [1, [addressKeyAddress], [txInitData], [1]]
);

// 지갑 생성 (3개 인자)
const walletAddress = await factory.calcAccountAddress(salt, encodedMasterKey, encodedTxKey);
await deployer.sendTransaction({ to: walletAddress, value: ethers.parseEther("1.0") }); // 프리펀딩
const nonce = await deployer.getNonce();
await factory.createAccount(salt, encodedMasterKey, encodedTxKey, { nonce });
```

---

### Step 8: 트랜잭션 전송 (TX Key)

```typescript
// calldata 빌드
const callData = zkapAccount.interface.encodeFunctionData("execute", [to, value, "0x"]);

// UserOp 빌드 + 서명
const userOpHash = await entryPoint.getUserOpHash(packedUserOp);

// ECDSA 서명: signingKey.sign() 사용 (signMessage 아님!)
const sig = ethers.Signature.from(txSigner.signingKey.sign(ethers.getBytes(userOpHash)));

// UserOp signature 포맷
userOp.signature = abiCoder.encode(
  ["uint8[]", "bytes[]"],
  [[0], [sig.serialized]]  // keyIndex=0 (첫 번째 TX key)
);

await entryPoint.handleOps([packedUserOp], beneficiary);
```

> **중요:** `signMessage()`를 사용하면 EIP-191 prefix가 추가되어 서명 검증이 실패합니다. 반드시 `signingKey.sign()`을 사용하세요.

---

### Step 9: TX Key 업데이트 (Master Key + ZK Proof)

**이것이 ZKAP의 핵심 데모입니다.**

```
1. updateTxKey UserOp 빌드 (서명 없이)
        ↓
2. UserOp 해시 계산
        ↓
3. random (31바이트) 생성
        ↓
4. zkNonce = Poseidon(userOpHash, random) 계산
        ↓
5. Google OAuth 로그인 (nonce=zkNonce 포함)
        ↓
6. JWT 토큰 획득 (nonce 클레임이 zkNonce와 일치)
        ↓
7. 컨트랙트에서 앵커 읽기 → anchorEvals + hanchor 분리
        ↓
8. prove(config, request) 호출 (~40초) → Groth16 증명
        ↓
9. ZK signature 인코딩 + UserOp 서명
        ↓
10. EntryPoint.handleOps() → 온체인 검증 → 실행
```

**Nonce 바인딩이 중요한 이유:**

JWT의 nonce = `Poseidon(userOpHash, random)` 이므로, 이 증명은 **특정 UserOp에만 유효**합니다. 같은 JWT로 다른 트랜잭션에 대한 증명을 생성할 수 없어 **리플레이 공격을 방지**합니다.

**ZK 서킷이 증명하는 것:**

> "나는 유효한 Google OAuth JWT를 소유하고 있으며, 이 JWT의 RSA 서명이 머클 트리에 등록된 공개키로 검증됩니다. 하지만 JWT 자체, 이메일, 이름 등의 개인정보는 공개하지 않습니다."

---

## 5. 주요 기술 상세

### Groth16 ZK-SNARK
- **곡선:** BN254 (alt_bn128)
- **EVM 지원:** precompile 0x06 (EC_ADD), 0x07 (EC_MUL), 0x08 (PAIRING)
- **증명 크기:** 고정 256바이트 (8 x uint256)
- **검증 시간:** ~300K gas (체인에 따라 상이)
- **Trusted Setup:** 서킷당 1회 필요 (manifest 기반 setup bundle 생성)

### Poseidon Hash
- ZK 서킷 내부에서 효율적인 해시 함수
- SHA256 대비 서킷 constraint 수가 ~100배 적음
- 머클 트리, 앵커, nonce 계산에 사용

### ERC-4337 Account Abstraction
- **EntryPoint:** 모든 UserOp을 처리하는 싱글톤 컨트랙트
- **UserOp:** 사용자 의도를 담은 패킷 (sender, callData, signature 등)
- **Paymaster:** 가스비 대납 (사용자가 ETH 없이도 트랜잭션 가능)
- **Factory:** 첫 UserOp에서 지갑을 배포 (counterfactual 주소)

---

## 6. treeHeight 매핑

서킷, SDK, 컨트랙트 간 `treeHeight` 값이 다르게 표현됩니다:

| 컨텍스트 | 값 | 설명 |
|----------|-----|------|
| `config.json`의 `tree_height` (스테이징 번들) | 15 | SDK 머클 경로 길이 — 단일 진실 소스 (`repos/zkap-circuit-output/config.json`) |
| SDK `JsCircuitConfig.treeHeight` | 15 | `tree_height`에서 직접 로드 (`src/config/circuit.ts` 참고) |
| 컨트랙트 `constructor(depth)` | 16 | `tree_height + 1`, `src/deploy/deploy-all.ts`에서 파생. 컨트랙트는 내부적으로 `__BaseMerkleTree_init(depth - 1)` 호출 |
| 머클 경로 길이 | 15 | `tree_height`와 동일 (= `depth - 1`) |

---

## 7. FAQ / 문제해결

**Q: Windows에서 사용 가능한가요?**
A: 아니요. `@baerae/zkap-zkp` 네이티브 바인딩이 macOS와 Linux만 지원합니다.

**Q: 서킷 빌드에 얼마나 걸리나요?**
A: 기본 n=1, k=1, tree_height=15 bundle 기준 약 30~60분, 16GB+ RAM 필요. 미리 빌드된 아티팩트를 사용할 수 있으면 더 빠릅니다.

**Q: `VerificationFailed()` 에러가 발생합니다.**
A: manifest 기반 setup bundle과 Groth16Verifier.sol이 같은 trusted setup에서 나왔는지 확인하고, bundle manifest가 circuit commit `1985bc3b443f6bef2d30493db534becc172116ac`(tag `v0.1.1-rc.3`)를 가리키는지 확인하세요.

**Q: `signMessage()`를 쓰면 왜 안 되나요?**
A: `signMessage()`는 EIP-191 prefix (`\x19Ethereum Signed Message:\n32`)를 추가합니다. 컨트랙트의 `ECDSA.recover(bytes32(msgHash), sig)`는 raw 해시를 기대하므로, `signingKey.sign()`을 사용해야 합니다.

**Q: aud 값을 큰따옴표로 감싸야 하나요?**
A: 아니요. TypeScript 문자열 값으로 `"client_id"`처럼 raw 값을 전달하세요. `'"client_id"'`처럼 값 안에 큰따옴표 문자를 넣으면 안 됩니다.

---

## 8. 라이선스

- **zkap-circuit:** MIT / Apache-2.0
- **zkap-contracts:** GPL-3.0
- **zkap-zkp-quickstart:** MIT

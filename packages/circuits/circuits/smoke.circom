pragma circom 2.2.3;

template SmokeTest() {
    signal input value;
    signal output squared;

    squared <== value * value;
}

component main = SmokeTest();

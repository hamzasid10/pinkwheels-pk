#!/usr/bin/env python3
"""Generate a standalone Xcode project with no dependency on XcodeGen or CocoaPods."""
import hashlib, json, re, sys
from pathlib import Path
from xml.etree.ElementTree import Element, SubElement, indent, tostring
root=Path(__file__).resolve().parents[1]
proj=root/"PinkWheelNative.xcodeproj"
app="PinkWheelNative"
test="PinkWheelNativeTests"
objects={}
def uid(key): return hashlib.sha1(("PinkWheelNative:"+key).encode()).hexdigest()[:24].upper()
def obj(key,isa,**props):
    ID=uid(key)
    assert ID not in objects
    objects[ID]={"isa":isa,**props}
    return ID
def ref(key):return uid(key)
def file_ref(name,path,type,**kwargs):
    return obj("file:"+name,"PBXFileReference",lastKnownFileType=type,path=path,sourceTree="<group>",**kwargs)
def build(key,fr):
    return obj("build:"+key,"PBXBuildFile",fileRef=fr)
def phase(key,isa,files):
    return obj("phase:"+key,isa,buildActionMask=2147483647,files=files,runOnlyForDeploymentPostprocessing=0)
app_src=[];app_files=[];test_src=[];test_files=[]
for file in sorted((root/app).glob("*.swift")):
    fr=file_ref("app:"+file.name,file.name,"sourcecode.swift")
    app_files.append(fr);app_src.append(build("app:"+file.name,fr))
for file in sorted((root/"Tests").glob("*.swift")):
    fr=file_ref("tests:"+file.name,file.name,"sourcecode.swift")
    test_files.append(fr);test_src.append(build("tests:"+file.name,fr))
assets=file_ref("assets","Assets.xcassets","folder.assetcatalog")
info=file_ref("info","Info.plist","text.plist.xml")
samples=file_ref("samples","Samples.json","text.json")
app_prod=obj("product:app","PBXFileReference",explicitFileType="wrapper.application",includeInIndex=0,path=app+".app",sourceTree="BUILT_PRODUCTS_DIR")
test_prod=obj("product:test","PBXFileReference",explicitFileType="wrapper.cfbundle",includeInIndex=0,path=test+".xctest",sourceTree="BUILT_PRODUCTS_DIR")
app_group=obj("group:app","PBXGroup",children=app_files+[assets,info],path=app,sourceTree="<group>")
test_group=obj("group:test","PBXGroup",children=test_files+[samples],path="Tests",sourceTree="<group>")
products=obj("group:products","PBXGroup",children=[app_prod,test_prod],name="Products",sourceTree="<group>")
main=obj("group:main","PBXGroup",children=[app_group,test_group,products],sourceTree="<group>")
app_phases=[phase("app:sources","PBXSourcesBuildPhase",app_src),phase("app:frameworks","PBXFrameworksBuildPhase",[]),phase("app:resources","PBXResourcesBuildPhase",[build("assets",assets)])]
test_phases=[phase("test:sources","PBXSourcesBuildPhase",test_src),phase("test:frameworks","PBXFrameworksBuildPhase",[]),phase("test:resources","PBXResourcesBuildPhase",[build("samples",samples)])]
def config(key,settings):
    result=[]
    for name in ("Debug","Release"):
        options=dict(settings)
        options.update(SWIFT_OPTIMIZATION_LEVEL="-Onone" if name=="Debug" else "-O",
                       DEBUG_INFORMATION_FORMAT="dwarf" if name=="Debug" else "dwarf-with-dsym")
        if name=="Debug":
            options.update(SWIFT_ACTIVE_COMPILATION_CONDITIONS="DEBUG",ENABLE_TESTABILITY="YES")
        else:
            options["SWIFT_COMPILATION_MODE"]="wholemodule"
        result.append(obj("config:"+key+":"+name,"XCBuildConfiguration",buildSettings=options,name=name))
    return obj("configlist:"+key,"XCConfigurationList",buildConfigurations=result,defaultConfigurationIsVisible=0,defaultConfigurationName="Debug")
common={"IPHONEOS_DEPLOYMENT_TARGET":"17.0","SDKROOT":"iphonesimulator","SWIFT_VERSION":"5.0","CLANG_ENABLE_MODULES":"YES","CLANG_ENABLE_OBJC_ARC":"YES","SUPPORTED_PLATFORMS":"iphonesimulator","TARGETED_DEVICE_FAMILY":"1,2","CODE_SIGNING_ALLOWED":"NO","ENABLE_USER_SCRIPT_SANDBOXING":"YES"}
project_cfg=config("project",common)
app_cfg=config("app",{**common,"PRODUCT_NAME":"$(TARGET_NAME)","PRODUCT_BUNDLE_IDENTIFIER":"com.pinkwheelpk.native.fixture","INFOPLIST_FILE":"PinkWheelNative/Info.plist","GENERATE_INFOPLIST_FILE":"NO","ASSETCATALOG_COMPILER_APPICON_NAME":"AppIcon","MARKETING_VERSION":"0.5.0","CURRENT_PROJECT_VERSION":"1","LD_RUNPATH_SEARCH_PATHS":["$(inherited)","@executable_path/Frameworks"],"SKIP_INSTALL":"YES"})
test_cfg=config("test",{**common,"PRODUCT_BUNDLE_IDENTIFIER":"com.pinkwheelpk.native.fixture.tests","PRODUCT_NAME":"$(TARGET_NAME)","GENERATE_INFOPLIST_FILE":"YES","TEST_HOST":"$(BUILT_PRODUCTS_DIR)/PinkWheelNative.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/PinkWheelNative","BUNDLE_LOADER":"$(TEST_HOST)","LD_RUNPATH_SEARCH_PATHS":["$(inherited)","@executable_path/Frameworks","@loader_path/Frameworks"],"SKIP_INSTALL":"YES"})
proxy=obj("proxy","PBXContainerItemProxy",containerPortal=ref("project"),proxyType=1,remoteGlobalIDString=ref("target:app"),remoteInfo=app)
dep=obj("dependency","PBXTargetDependency",target=ref("target:app"),targetProxy=proxy)
app_target=obj("target:app","PBXNativeTarget",buildConfigurationList=app_cfg,buildPhases=app_phases,buildRules=[],dependencies=[],name=app,productName=app,productReference=app_prod,productType="com.apple.product-type.application")
test_target=obj("target:test","PBXNativeTarget",buildConfigurationList=test_cfg,buildPhases=test_phases,buildRules=[],dependencies=[dep],name=test,productName=test,productReference=test_prod,productType="com.apple.product-type.bundle.unit-test")
project=obj("project","PBXProject",attributes={"BuildIndependentTargetsInParallel":"YES","LastSwiftUpdateCheck":"1500","LastUpgradeCheck":"1500","TargetAttributes":{app_target:{"CreatedOnToolsVersion":"15.0"},test_target:{"CreatedOnToolsVersion":"15.0","TestTargetID":app_target}}},buildConfigurationList=project_cfg,compatibilityVersion="Xcode 14.0",developmentRegion="en",hasScannedForEncodings=0,knownRegions=["en","Base"],mainGroup=main,productRefGroup=products,projectDirPath="",projectRoot="",targets=[app_target,test_target])
def render(v,level=0):
    tab="\t"*level; nxt="\t"*(level+1)
    if isinstance(v,dict):
        return "{\n"+"".join(nxt+render(k)+" = "+render(x,level+1)+";\n" for k,x in v.items())+tab+"}"
    if isinstance(v,list):
        return "(\n"+"".join(nxt+render(x,level+1)+",\n" for x in v)+tab+")"
    if isinstance(v,int):return str(v)
    return v if re.fullmatch(r"[A-Za-z0-9_./]+",v) else json.dumps(v)
content="// !$*UTF8*$!\n"+render({"archiveVersion":1,"classes":{},"objectVersion":56,"objects":objects,"rootObject":project})+"\n"
scheme=Element("Scheme",{"LastUpgradeVersion":"1500","version":"1.7"})
build_action=SubElement(scheme,"BuildAction",{"parallelizeBuildables":"YES","buildImplicitDependencies":"YES"})
entries=SubElement(build_action,"BuildActionEntries")
def reference(parent, target_id, product_name, blueprint):
    SubElement(parent,"BuildableReference",{"BuildableIdentifier":"primary","BlueprintIdentifier":target_id,"BuildableName":product_name,"BlueprintName":blueprint,"ReferencedContainer":"container:PinkWheelNative.xcodeproj"})
entry=SubElement(entries,"BuildActionEntry",{"buildForTesting":"YES","buildForRunning":"YES","buildForProfiling":"NO","buildForArchiving":"NO","buildForAnalyzing":"YES"})
reference(entry,app_target,app+".app",app)
test_action=SubElement(scheme,"TestAction",{"buildConfiguration":"Debug","selectedDebuggerIdentifier":"Xcode.DebuggerFoundation.Debugger.LLDB","selectedLauncherIdentifier":"Xcode.DebuggerFoundation.Launcher.LLDB","shouldUseLaunchSchemeArgsEnv":"YES"})
testables=SubElement(test_action,"Testables")
ref_el=SubElement(testables,"TestableReference",{"skipped":"NO"})
reference(ref_el,test_target,test+".xctest",test)
launch=SubElement(scheme,"LaunchAction",{"buildConfiguration":"Debug","selectedDebuggerIdentifier":"Xcode.DebuggerFoundation.Debugger.LLDB","selectedLauncherIdentifier":"Xcode.DebuggerFoundation.Launcher.LLDB","launchStyle":"0","useCustomWorkingDirectory":"NO","ignoresPersistentStateOnLaunch":"NO","debugDocumentVersioning":"YES","debugServiceExtension":"internal","allowLocationSimulation":"NO"})
reference(SubElement(launch,"BuildableProductRunnable",{"runnableDebuggingMode":"0"}),app_target,app+".app",app)
SubElement(scheme,"AnalyzeAction",{"buildConfiguration":"Debug"})
indent(scheme)
scheme_text='<?xml version="1.0" encoding="UTF-8"?>\n'+tostring(scheme,encoding="unicode")+"\n"
files={proj/"project.pbxproj":content,proj/"xcshareddata/xcschemes/PinkWheelNative.xcscheme":scheme_text}
for path,value in files.items():
    if "--check" in sys.argv:assert path.read_text()==value,f"Project drift: {path}"
    else:path.parent.mkdir(parents=True,exist_ok=True);path.write_text(value)
print(f"Standalone project: {len(app_src)} Swift app files, {len(test_src)} Swift test files, simulator only")
